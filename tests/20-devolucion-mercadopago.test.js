// Mercado Pago: al anular una venta cobrada con QR, devolver el dinero automáticamente
defineTests(async (t) => {
    const llamadas = [];
    let refundFalla = false;
    function query() {
        const q = {
            select() { return q; }, eq() { return q; }, order() { return q; }, limit() { return q; },
            insert() { return q; }, upsert() { return q; }, update() { return q; },
            single() { return q; }, maybeSingle() { return q; },
            then(ok, ko) { return Promise.resolve({ data: null, error: null }).then(ok, ko); }
        };
        return q;
    }
    supabaseClient = {
        channel: () => ({ on() { return this; }, subscribe() { return this; } }),
        auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
        from: () => query(),
        rpc: async () => ({ data: null, error: null }),
        functions: {
            invoke: async (name, { body }) => {
                llamadas.push(JSON.parse(JSON.stringify(body)));
                if (body.action === 'status') return { data: { ok: true, connected: true }, error: null };
                if (body.action === 'refund_order') {
                    if (refundFalla) return { data: null, error: { message: 'non-2xx', context: { json: async () => ({ ok: false, error: 'Mercado Pago no pudo hacer la devolución: saldo insuficiente' }) } } };
                    return { data: { ok: true, order_id: body.order_id, status: 'refunded', refunded: true, refunded_amount: 1000 }, error: null };
                }
                if (body.action === 'reconcile') return { data: { ok: true, orders: [{ order_id: 'ORD7', amount: 500, status: 'processed', payment_id: 'PAY7', created_at: new Date().toISOString() }] }, error: null };
                return { data: { ok: true }, error: null };
            }
        }
    };
    supabaseInitialized = true;
    isLocalOfflineMode = false;
    myStoreId = 'store-hd';
    currentUserRole = 'admin';

    t.resetState();
    state.settings.storeTax = 0;
    state.products.push({ id: 'p1', sku: 'A1', name: 'Casco', category: 'Accesorios', cost: 1, price: 1000, stock: 5, stockMin: 1, stockWholesale: 0, isCombo: false, isFractional: false, components: [] });
    const nuevaVenta = (id) => {
        const v = {
            id, date: new Date().toISOString(), customerName: 'Consumidor Final',
            items: [{ id: 'p1', name: 'Casco', price: 1000, quantity: 1 }], subtotal: 1000, discount: 0, tax: 0, total: 1000,
            paymentMethod: 'mercadopago', payments: [{ method: 'mercadopago', amount: 1000 }], amountReceived: 1000, changeReturned: 0,
            status: 'completed', estado_fiscal: 'no_requerido',
            mercadoPago: { order_id: 'ORD-' + id, payment_id: 'PAY-' + id, amount: 1000, estado: 'aprobado' }
        };
        state.sales.push(v);
        return v;
    };
    const confirmOriginal = window.confirm;
    let respuestas = [];
    const preguntas = [];
    window.confirm = (m) => { preguntas.push(String(m)); return respuestas.length ? respuestas.shift() : true; };

    // 1) Anular y devolver
    let v = nuevaVenta('V-1');
    activeReceiptId = 'V-1';
    t.alerts.length = 0;
    respuestas = [true, true];
    await voidSale();
    t.ok(/cobró con QR de Mercado Pago/.test(preguntas[1] || ''), 'Al anular pregunta si devolver el dinero por Mercado Pago', preguntas[1]);
    t.eq(llamadas.filter(l => l.action === 'refund_order').pop(), { action: 'refund_order', order_id: 'ORD-V-1', sale_id: 'V-1' }, 'Pide la devolución de ese cobro, indicando la venta');
    t.eq([v.status, v.mercadoPago.devolucion.estado, v.mercadoPago.devolucion.monto], ['voided', 'devuelta', 1000], 'Venta anulada y dinero devuelto');
    t.ok(/Dinero devuelto al cliente/.test(t.lastAlert()), 'Lo confirma al cajero', t.lastAlert());
    t.ok(/Dinero devuelto/.test(document.getElementById('history-table-body').textContent), 'El historial lo muestra');
    t.ok(/dinero devuelto/.test(renderReceipt(v, state.settings)), 'El comprobante lo indica');

    // 2) No devolver: se anula igual, sin llamar a Mercado Pago
    v = nuevaVenta('V-2');
    activeReceiptId = 'V-2';
    const antes = llamadas.filter(l => l.action === 'refund_order').length;
    respuestas = [true, false];
    await voidSale();
    t.eq([v.status, v.mercadoPago.devolucion, llamadas.filter(l => l.action === 'refund_order').length], ['voided', undefined, antes], 'Si elige no devolver: se anula sin tocar Mercado Pago');

    // 3) Mercado Pago falla: queda pendiente con reintento
    v = nuevaVenta('V-3');
    activeReceiptId = 'V-3';
    refundFalla = true;
    respuestas = [true, true];
    await voidSale();
    t.eq([v.status, v.mercadoPago.devolucion.estado], ['voided', 'pendiente'], 'Si Mercado Pago falla: venta anulada, devolución pendiente');
    t.ok(/saldo insuficiente/.test(t.lastAlert()), 'Explica el motivo', t.lastAlert());
    t.ok(/Devolución pendiente/.test(document.getElementById('history-table-body').textContent), 'El historial ofrece reintentar');
    refundFalla = false;
    respuestas = [true];
    await retryRefundMp('V-3');
    t.eq(v.mercadoPago.devolucion.estado, 'devuelta', 'Al reintentar se devuelve');

    // 4) Venta sin QR: no pregunta nada de Mercado Pago
    state.sales.push({ id: 'V-4', date: new Date().toISOString(), customerName: 'CF', items: [{ id: 'p1', name: 'Casco', price: 1000, quantity: 1 }], subtotal: 1000, discount: 0, tax: 0, total: 1000, paymentMethod: 'cash', amountReceived: 1000, changeReturned: 0, status: 'completed', estado_fiscal: 'no_requerido' });
    activeReceiptId = 'V-4';
    preguntas.length = 0;
    respuestas = [true];
    await voidSale();
    t.eq(preguntas.length, 1, 'Venta en efectivo: solo la confirmación de anular');

    // 5) Cobro sin venta: el administrador lo puede devolver desde el aviso
    await mpRevisarCobrosSinVenta(true);
    const banner = document.getElementById('mp-pendientes-banner');
    t.ok(/Devolver/.test(banner.textContent), 'El aviso de cobros sin venta ofrece devolver');
    respuestas = [true];
    await mpDevolverCobroSinVenta('ORD7');
    t.eq(llamadas.filter(l => l.action === 'refund_order').pop(), { action: 'refund_order', order_id: 'ORD7' }, 'Devuelve ese cobro');
    t.eq(banner.style.display, 'none', 'Y desaparece del aviso');

    window.confirm = confirmOriginal;
    t.eq(t.jsErrors, [], 'Sin errores de JavaScript');
});
