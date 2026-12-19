// Mercado Pago: número de operación visible y cobros pagados que no quedaron en ninguna venta
defineTests(async (t) => {
    const llamadas = [];
    let pendientes = [
        { order_id: 'ORD9', amount: 2500, status: 'processed', payment_id: 'PAY9', created_at: new Date(Date.now() - 3600000).toISOString() },
        { order_id: 'ORD8', amount: 800, status: 'processed', payment_id: 'PAY8', created_at: new Date(Date.now() - 7200000).toISOString() }
    ];
    function query() {
        const q = {
            select() { return q; }, eq() { return q; }, order() { return q; }, limit() { return q; },
            insert() { return q; }, upsert() { return q; }, update() { return q; }, range() { return q; }, gte() { return q; }, lte() { return q; },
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
                if (body.action === 'status') return { data: { ok: true, connected: true, nickname: 'HDRACING' }, error: null };
                if (body.action === 'reconcile') return { data: { ok: true, orders: pendientes }, error: null };
                if (body.action === 'resolve_order') { pendientes = pendientes.filter(o => o.order_id !== body.order_id); return { data: { ok: true }, error: null }; }
                return { data: { ok: true }, error: null };
            }
        }
    };
    supabaseInitialized = true;
    isLocalOfflineMode = false;
    myStoreId = 'store-hd';
    currentUserRole = 'admin';
    mpEstado.cargado = false;
    const $ = (id) => document.getElementById(id);

    t.resetState();
    state.settings.storeTax = 0;
    const venta = {
        id: 'V-111111', date: new Date().toISOString(), customerName: 'Consumidor Final',
        items: [{ id: 'p1', name: 'Casco', price: 1000, quantity: 1 }], subtotal: 1000, discount: 0, tax: 0, total: 1000,
        paymentMethod: 'mercadopago', payments: [{ method: 'mercadopago', amount: 1000 }], amountReceived: 1000, changeReturned: 0,
        status: 'completed', estado_fiscal: 'no_requerido',
        mercadoPago: { order_id: 'ORD1', payment_id: 'PAY123', payment_method: 'account_money', amount: 1000, estado: 'aprobado' }
    };
    state.sales.push(venta);

    // Número de operación en el historial, el comprobante y la caja
    window.location.hash = '#historial';
    await t.wait(300);
    renderHistory();
    await t.wait(100);
    t.ok(/QR · Op\. PAY123/.test($('history-table-body').textContent), 'El historial muestra la operación de Mercado Pago');
    t.ok(/Op\. Mercado Pago: PAY123/.test(renderReceipt(venta, state.settings).replace(/<[^>]+>/g, '')), 'El comprobante muestra la operación');
    const mov = compileAllCashMovements(null, 'local').find(m => m.id === 'V-111111');
    t.ok(mov && /QR Op\. PAY123/.test(mov.concept), 'La caja muestra la operación en el movimiento', mov && mov.concept);

    // Cobros pagados sin venta
    await mpRevisarCobrosSinVenta(true);
    const banner = $('mp-pendientes-banner');
    t.ok(banner.style.display !== 'none', 'El historial avisa de cobros pagados sin venta');
    t.ok(/Hay 2 cobros/.test(banner.textContent) && /2500\.00/.test(banner.textContent) && /Op\. PAY9/.test(banner.textContent), 'Muestra monto y operación de cada uno', banner.textContent.replace(/\s+/g, ' '));
    t.ok(llamadas.some(l => l.action === 'reconcile'), 'Se consulta al servidor (que también actualiza los cobros que quedaron esperando)');

    const promptOriginal = window.prompt;
    window.prompt = () => 'Venta V-222';
    await mpMarcarRevisado('ORD9');
    window.prompt = promptOriginal;
    t.eq(llamadas.filter(l => l.action === 'resolve_order').pop(), { action: 'resolve_order', order_id: 'ORD9', note: 'Venta V-222' }, 'El administrador lo marca como resuelto con una nota');
    t.ok(/Hay 1 cobro/.test(banner.textContent) && !/PAY9/.test(banner.textContent), 'Desaparece de la lista');

    // El cajero lo ve pero no puede marcarlo
    currentUserRole = 'cajero';
    renderMpPendientes();
    t.ok(/Avisale al administrador/.test(banner.textContent) && !banner.querySelector('button'), 'El cajero ve el aviso, sin poder marcarlo');

    // No se consulta en cada render (máximo una vez por minuto)
    const antes = llamadas.filter(l => l.action === 'reconcile').length;
    await mpRevisarCobrosSinVenta();
    t.eq(llamadas.filter(l => l.action === 'reconcile').length, antes, 'No consulta al servidor en cada pantalla');

    pendientes = [];
    await mpRevisarCobrosSinVenta(true);
    t.eq(banner.style.display, 'none', 'Sin cobros pendientes no se muestra nada');

    t.eq(t.jsErrors, [], 'Sin errores de JavaScript');
});
