// Cobro con Pago Mixto (efectivo + transferencia, 50/50, cta. cte. parcial, caja, metricas y anulacion)
defineTests(async (t) => {
    t.resetState();
    state.cashClosures = [];
    state.cashMovements = [];
    const prevTax = state.settings ? state.settings.storeTax : 0;
    if (state.settings) state.settings.storeTax = 0;

    state.products.push(
        { id: 'p_mix_1', sku: 'MIX-1', name: 'Kit Transmisión', category: 'Transmisión', cost: 400, price: 1000, stock: 10, stockMin: 1, stockWholesale: 0, isCombo: false, isFractional: false, components: [] }
    );
    state.customers.push(
        { id: 'c_mix_1', name: 'Juan Pérez', dni: '12345678', phone: '11223344', hasCreditAccount: true, creditLimit: 2000, deuda: 0, points: 0, ctaCteMovements: [] }
    );

    // 1. Mitad y mitad (50/50) Efectivo + Transferencia
    addCartItem('p_mix_1');
    openCheckoutModal();
    selectCheckoutMethod('mixed');

    t.ok(document.getElementById('checkout-mixed-inputs').style.display !== 'none', 'Pago Mixto muestra el panel de desglose');
    document.getElementById('mixed-split-half-btn').click();
    t.ok(!document.getElementById('checkout-confirm-btn').disabled, 'Mitad y Mitad habilita el botón de confirmar');

    await processCheckout();
    const sale1 = state.sales[state.sales.length - 1];
    t.eq(sale1.paymentMethod, 'mixed', 'Venta guardada con paymentMethod = mixed');
    t.eq(sale1.payments, [{ method: 'cash', amount: 500 }, { method: 'transfer', amount: 500 }], 'Desglose 50/50 guardado correctamente');

    const receiptHtml = renderReceipt(sale1, state.settings);
    t.ok(receiptHtml.includes('Pago Mixto') && receiptHtml.includes('Efectivo') && receiptHtml.includes('Transferencia Bancaria'), 'El recibo muestra el desglose de Pago Mixto');

    const metrics1 = getShiftMetrics('local');
    t.eq(metrics1.cashSales, 500, 'Caja suma solo los $500 en efectivo');
    t.eq(metrics1.transferSales, 500, 'Caja suma los $500 por transferencia');
    t.eq(metrics1.grandTotal, 1000, 'Total facturado del turno es $1000');

    const movs = compileAllCashMovements(null, 'local');
    t.eq(movs.filter(m => m.id === sale1.id).length, 2, 'Caja genera un movimiento por cada medio de pago');

    const perf = calcSalesPerformance([sale1]);
    t.eq(perf.payments.cash, 500, 'Métricas asigna $500 a Efectivo');
    t.eq(perf.payments.transfer, 500, 'Métricas asigna $500 a Transferencia');

    await t.wait(10);

    // 2. Pago mixto con Cuenta Corriente parcial ($300 Efectivo + $700 Cta. Cte.) y anulación
    const custSelect = document.getElementById('cart-customer-select');
    if (typeof renderCart === 'function') {
        const opt = document.createElement('option');
        opt.value = 'c_mix_1';
        opt.textContent = 'Juan Pérez';
        custSelect.appendChild(opt);
    }
    custSelect.value = 'c_mix_1';

    addCartItem('p_mix_1');
    openCheckoutModal();
    selectCheckoutMethod('mixed');

    const rows = document.querySelectorAll('#checkout-mixed-rows .mixed-payment-row');
    rows[0].querySelector('.mixed-method-select').value = 'cash';
    rows[0].querySelector('.mixed-amount-input').value = '300';
    rows[0].querySelector('.mixed-amount-input').dispatchEvent(new Event('input', { bubbles: true }));
    rows[1].querySelector('.mixed-method-select').value = 'credit';
    rows[1].querySelector('.mixed-method-select').dispatchEvent(new Event('change', { bubbles: true }));

    t.eq(rows[1].querySelector('.mixed-amount-input').value, '700.00', 'Segunda fila autocompleta los $700 restantes');
    t.ok(!document.getElementById('checkout-confirm-btn').disabled, 'Pago mixto con Cta. Cte. válido habilita confirmar');

    await processCheckout();
    const sale2 = state.sales[state.sales.length - 1];
    const cust = state.customers.find(c => c.id === 'c_mix_1');
    t.eq(cust.deuda, 700, 'Solo la parte de Cuenta Corriente ($700) se carga a deuda');

    activeReceiptId = sale2.id;
    voidSale();
    t.eq(cust.deuda, 0, 'Anular venta mixta revierte exactamente los $700 de Cuenta Corriente');

    const metricsAfterVoid = getShiftMetrics('local');
    t.eq(metricsAfterVoid.voidsTotal, 300, 'Anulación en caja descuenta solo la porción en efectivo ($300)');
    if (state.settings) state.settings.storeTax = prevTax;
});
