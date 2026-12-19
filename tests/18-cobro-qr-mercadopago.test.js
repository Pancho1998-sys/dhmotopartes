// Cobro con QR de Mercado Pago: la venta se registra solo cuando Mercado Pago confirma el pago
defineTests(async (t) => {
    const llamadas = [];
    const mp = { conectado: true, crearFalla: false, estados: [], cancelPaga: false, ordenes: 0 };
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
                const ok = (d) => ({ data: { ok: true, ...d }, error: null });
                switch (body.action) {
                    case 'status': return ok({ connected: mp.conectado, nickname: 'HDRACING' });
                    case 'create_order':
                        if (mp.crearFalla) return { data: null, error: { message: 'non-2xx', context: { json: async () => ({ ok: false, error: 'Mercado Pago no pudo generar el QR: pos_not_found' }) } } };
                        mp.ordenes++;
                        return ok({ order_id: 'ORD' + mp.ordenes, qr_data: '00020101021243650016com.mercadolibre0201306' + mp.ordenes, amount: body.amount, expires_in: 600, status: 'created' });
                    case 'order_status': {
                        const st = mp.estados.length ? mp.estados.shift() : 'created';
                        return ok({ order_id: body.order_id, status: st, paid: st === 'processed', payment_id: st === 'processed' ? 'PAY-' + body.order_id : null, payment_method: st === 'processed' ? 'account_money' : null, amount: 1000 });
                    }
                    case 'cancel_order':
                        return mp.cancelPaga
                            ? ok({ order_id: body.order_id, status: 'processed', paid: true, payment_id: 'PAY-' + body.order_id, amount: 1000 })
                            : ok({ order_id: body.order_id, status: 'canceled', paid: false });
                    case 'link_sale': return ok({});
                }
                return { data: { ok: false, error: 'Acción desconocida' }, error: null };
            }
        }
    };
    supabaseInitialized = true;
    isLocalOfflineMode = false;
    myStoreId = 'store-hd';
    currentUserRole = 'cajero';
    MP_POLL_MS = 40;
    mpEstado.cargado = false;

    t.resetState();
    state.settings.storeTax = 0;
    state.settings.storeName = 'HD Racing';
    state.products.push({ id: 'p1', sku: 'A1', name: 'Casco', category: 'Accesorios', cost: 1, price: 1000, stock: 10, stockMin: 1, stockWholesale: 0, isCombo: false, isFractional: false, components: [] });
    const $ = (id) => document.getElementById(id);
    const stock = () => state.products.find(p => p.id === 'p1').stock;
    const qrAbierto = () => $('modal-mp-qr').classList.contains('active');
    async function esperar(cond, ms = 2000) {
        const fin = Date.now() + ms;
        while (!cond() && Date.now() < fin) await t.wait(20);
        return cond();
    }
    async function abrirCobroMp() {
        state.cart = [];
        addCartItem('p1');
        renderCart();
        openCheckoutModal();
        await t.wait(80);
        selectCheckoutMethod('mercadopago');
    }

    // 1) Pago aprobado
    await abrirCobroMp();
    t.ok($('checkout-mp-qr-hint').style.display !== 'none', 'Con Mercado Pago conectado, el cobro avisa que se mostrará el QR');
    mp.estados = ['created', 'created', 'processed'];
    let ventas = state.sales.length;
    let cobro = processCheckout();
    t.ok(await esperar(() => qrAbierto() && !!$('mp-qr-image').querySelector('img')), 'Se muestra el QR para que el cliente pague');
    t.ok(/1000\.00/.test($('mp-qr-amount').textContent), 'Con el monto exacto', $('mp-qr-amount').textContent);
    t.eq(state.sales.length, ventas, 'Mientras no paga, la venta NO se registra');
    t.eq(stock(), 10, 'Ni se descuenta stock');
    await cobro;
    t.ok(!qrAbierto(), 'Al aprobarse el pago se cierra el QR');
    let venta = state.sales[state.sales.length - 1];
    t.eq(state.sales.length, ventas + 1, 'Pago aprobado: la venta se registra sola');
    t.eq(venta.mercadoPago && [venta.mercadoPago.order_id, venta.mercadoPago.payment_id, venta.mercadoPago.estado], ['ORD1', 'PAY-ORD1', 'aprobado'], 'La venta guarda la operación de Mercado Pago');
    t.eq([venta.paymentMethod, stock()], ['mercadopago', 9], 'Medio Mercado Pago y stock descontado');
    t.eq(llamadas.filter(l => l.action === 'create_order').pop().amount, 1000, 'El QR se pide por el total');
    t.ok(llamadas.some(l => l.action === 'link_sale' && l.order_id === 'ORD1' && l.sale_id === venta.id), 'El cobro queda vinculado a la venta en el servidor');
    closeModal('modal-receipt', false);

    // 2) Cancelar el cobro: no se registra nada
    await abrirCobroMp();
    mp.estados = [];
    ventas = state.sales.length;
    cobro = processCheckout();
    await esperar(() => qrAbierto() && !!$('mp-qr-image').querySelector('img'));
    await cancelarQrMp();
    await cobro;
    t.eq([state.sales.length, stock()], [ventas, 9], 'Cobro cancelado: no hay venta ni movimiento de stock');
    t.ok(llamadas.some(l => l.action === 'cancel_order' && l.order_id === 'ORD2'), 'Se cancela el QR en Mercado Pago');
    t.ok($('modal-checkout').classList.contains('active'), 'Vuelve a la ventana de cobro para elegir otro medio');

    // 3) El cliente pagó justo mientras el cajero cancelaba: se registra igual
    mp.cancelPaga = true;
    cobro = processCheckout();
    await esperar(() => qrAbierto() && !!$('mp-qr-image').querySelector('img'));
    t.alerts.length = 0;
    await cancelarQrMp();
    await cobro;
    t.eq(state.sales.length, ventas + 1, 'Si ya había pagado al cancelar, la venta se registra');
    t.ok(/ya había pagado/.test(t.alerts.join(' ')), 'Y se avisa al cajero');
    mp.cancelPaga = false;
    closeModal('modal-receipt', false);

    // 4) QR vencido: ofrece uno nuevo
    await abrirCobroMp();
    mp.estados = ['expired'];
    ventas = state.sales.length;
    cobro = processCheckout();
    t.ok(await esperar(() => /venció/.test($('mp-qr-status').textContent)), 'QR vencido: lo avisa');
    t.ok($('mp-qr-retry-btn').style.display !== 'none', 'Ofrece generar un QR nuevo');
    mp.estados = ['processed'];
    reintentarQrMp();
    await cobro;
    t.eq(state.sales.length, ventas + 1, 'Con el QR nuevo pagado, se registra la venta');
    closeModal('modal-receipt', false);

    // 5) Mercado Pago no genera el QR: se puede cobrar a mano con confirmación
    await abrirCobroMp();
    mp.crearFalla = true;
    ventas = state.sales.length;
    cobro = processCheckout();
    t.ok(await esperar(() => /pos_not_found/.test($('mp-qr-status').textContent)), 'Si no se genera el QR, muestra el motivo', $('mp-qr-status').textContent);
    t.ok($('mp-qr-manual-btn').style.display !== 'none', 'Ofrece cobrar sin QR');
    cobroManualMp();
    await cobro;
    venta = state.sales[state.sales.length - 1];
    t.eq([state.sales.length, venta.paymentMethod, venta.mercadoPago], [ventas + 1, 'mercadopago', undefined], 'Cobro manual: venta registrada sin operación de Mercado Pago');
    mp.crearFalla = false;
    closeModal('modal-receipt', false);

    // 6) Pago mixto: el QR va solo por la parte de Mercado Pago
    state.cart = [];
    addCartItem('p1');
    renderCart();
    openCheckoutModal();
    await t.wait(80);
    selectCheckoutMethod('mixed');
    const filas = document.querySelectorAll('#checkout-mixed-rows .mixed-payment-row');
    filas[0].querySelector('.mixed-method-select').value = 'cash';
    filas[0].querySelector('.mixed-amount-input').value = 400;
    filas[1].querySelector('.mixed-method-select').value = 'mercadopago';
    filas[1].querySelector('.mixed-amount-input').value = 600;
    recalculateMixedPayments();
    t.ok($('checkout-mp-qr-hint').style.display !== 'none', 'Pago mixto con Mercado Pago: también avisa del QR');
    mp.estados = ['processed'];
    await processCheckout();
    t.eq(llamadas.filter(l => l.action === 'create_order').pop().amount, 600, 'El QR se pide solo por la parte de Mercado Pago');
    venta = state.sales[state.sales.length - 1];
    t.eq(venta.payments, [{ method: 'cash', amount: 400 }, { method: 'mercadopago', amount: 600 }], 'La venta guarda el desglose');
    closeModal('modal-receipt', false);

    // 7) Sin Mercado Pago conectado: cobro manual como siempre (sin QR)
    mp.conectado = false;
    mpEstado.cargado = false;
    await abrirCobroMp();
    t.ok($('checkout-mp-qr-hint').style.display === 'none', 'Sin conectar no avisa del QR');
    const creadas = llamadas.filter(l => l.action === 'create_order').length;
    ventas = state.sales.length;
    await processCheckout();
    t.eq([state.sales.length, llamadas.filter(l => l.action === 'create_order').length], [ventas + 1, creadas], 'Sin conectar: se registra directo, sin QR');
    closeModal('modal-receipt', false);

    t.eq(t.jsErrors, [], 'Sin errores de JavaScript');
});
