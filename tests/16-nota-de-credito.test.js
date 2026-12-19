// Nota de crédito al anular una venta facturada (misma letra, asociada a la factura)
defineTests(async (t) => {
    const fiscalKey = () => `dhmotopartes_fiscal_${(typeof myStoreId !== 'undefined' && myStoreId) ? myStoreId : 'local'}`;
    localStorage.setItem(fiscalKey(), JSON.stringify({ cuit: '20301234563', pos_number: 3, iva_condition: 'RI' }));
    window.facturador = new MockFacturador();
    const $ = (id) => document.getElementById(id);

    t.resetState();
    state.settings.storeTax = 0;
    state.products.push({ id: 'p1', sku: 'A1', name: 'Casco', category: 'Accesorios', cost: 1, price: 1210, stock: 50, stockMin: 1, stockWholesale: 0, isCombo: false, isFractional: false, components: [] });

    // Venta con Factura A
    state.cart = [];
    addCartItem('p1');
    renderCart();
    openCheckoutModal();
    await t.wait(150);
    $('checkout-emit-invoice').checked = true;
    $('checkout-emit-invoice').dispatchEvent(new Event('change'));
    $('checkout-cash-received').value = 99999;
    $('checkout-receptor-mode').value = 'otro';
    $('checkout-receptor-mode').dispatchEvent(new Event('change'));
    $('checkout-receptor-doc-tipo').value = '80';
    $('checkout-receptor-doc-nro').value = '30712345671';
    $('checkout-receptor-cond-iva').value = '1';
    $('checkout-receptor-nombre').value = 'Taller SRL';
    $('checkout-receptor-cond-iva').dispatchEvent(new Event('change'));
    await processCheckout();
    await t.wait(1300);
    const venta = state.sales[state.sales.length - 1];
    t.eq([venta.estado_fiscal, venta.letra_comprobante], ['emitido', 'A'], 'Venta con Factura A');

    // Lo que se manda a ARCA
    const nc = resolverNotaCreditoDeVenta(venta, { cuit: '20301234563', pos_number: 3, iva_condition: 'RI' });
    t.eq([nc.ok, nc.letra, nc.cbteTipo], [true, 'A', 3], 'Factura A se anula con Nota de Crédito A (código 3)');
    const nroFactura = Number(venta.nro_comprobante.split('-')[1]);
    t.eq([nc.asociado.tipo, nc.asociado.pto_vta, nc.asociado.nro, nc.asociado.cuit], [1, 3, nroFactura, '20301234563'], 'La nota de crédito va asociada a la factura original');
    t.ok(/^\d{8}$/.test(nc.asociado.cbte_fch), 'Fecha de la factura asociada en formato AAAAMMDD', nc.asociado.cbte_fch);
    t.eq([nc.receptor.docNro, nc.importes.imp_total, nc.importes.imp_neto, nc.importes.imp_iva], [30712345671, 1210, 1000, 210], 'Mismo receptor e importes que la factura');
    t.eq(resolverNotaCreditoDeVenta({ ...venta, letra_comprobante: 'B', cbte_tipo: 6 }, {}).cbteTipo, 8, 'Factura B se anula con Nota de Crédito B (código 8)');
    t.eq(resolverNotaCreditoDeVenta({ ...venta, letra_comprobante: 'C', cbte_tipo: 11 }, {}).cbteTipo, 13, 'Factura C se anula con Nota de Crédito C (código 13)');
    t.ok(!resolverNotaCreditoDeVenta({ ...venta, estado_fiscal: 'pendiente' }, {}).ok, 'Sin factura emitida no hay nota de crédito');

    // Anular: devuelve stock y emite la nota de crédito
    const stockAntes = state.products.find(p => p.id === 'p1').stock;
    activeReceiptId = venta.id;
    t.alerts.length = 0;
    await voidSale();
    t.eq(venta.status, 'voided', 'La venta queda anulada');
    t.eq(state.products.find(p => p.id === 'p1').stock, stockAntes + 1, 'Se devuelve el stock');
    t.eq(venta.nota_credito && [venta.nota_credito.estado, venta.nota_credito.letra, venta.nota_credito.cbte_tipo], ['emitida', 'A', 3], 'Se emite la nota de crédito A');
    t.ok(/Nota de crédito A emitida/.test(t.lastAlert()), 'Avisa la nota de crédito emitida', t.lastAlert());
    const fila = $('history-table-body') ? $('history-table-body').textContent : document.body.textContent;
    t.ok(/Nota de Crédito A/.test(fila), 'El historial muestra la nota de crédito');
    viewSaleDetail(venta.id);
    const txt = $('receipt-modal-content').textContent.replace(/\s+/g, ' ');
    t.ok(/NOTA DE CRÉDITO A/.test(txt) && new RegExp('CAE: ' + venta.nota_credito.cae).test(txt), 'El comprobante muestra la nota de crédito y su CAE', txt.slice(-400));
    closeModal('modal-receipt', false);

    // Si ARCA falla: la venta se anula igual y la nota queda pendiente para reintentar
    const venta2 = { ...JSON.parse(JSON.stringify(venta)), id: 'v2', status: 'completed', nota_credito: undefined };
    state.sales.push(venta2);
    const original = MockFacturador.prototype.emitirNotaCredito;
    MockFacturador.prototype.emitirNotaCredito = async () => ({ success: false, error: 'ARCA fuera de servicio' });
    activeReceiptId = 'v2';
    await voidSale();
    t.eq([venta2.status, venta2.nota_credito.estado], ['voided', 'pendiente'], 'ARCA falla: venta anulada, nota de crédito pendiente');
    t.ok(/No se pudo emitir la nota de crédito: ARCA fuera de servicio/.test(t.lastAlert()), 'Explica el error de ARCA', t.lastAlert());
    t.ok(/Nota de crédito pendiente/.test(document.body.textContent), 'El historial ofrece reintentar');
    MockFacturador.prototype.emitirNotaCredito = original;
    await retryCreditNote('v2');
    t.eq(venta2.nota_credito.estado, 'emitida', 'Al reintentar se emite la nota de crédito');

    // Factura pendiente que nunca salió: al anular se cancela, sin nota de crédito
    state.sales.push({ id: 'v3', date: new Date().toISOString(), items: [{ id: 'p1', name: 'Casco', price: 1210, quantity: 1 }], subtotal: 1210, tax: 0, discount: 0, total: 1210, paymentMethod: 'cash', amountReceived: 1210, changeReturned: 0, status: 'completed', estado_fiscal: 'pendiente' });
    activeReceiptId = 'v3';
    await voidSale();
    t.eq([state.sales.find(s => s.id === 'v3').estado_fiscal, state.sales.find(s => s.id === 'v3').nota_credito], ['cancelado', undefined], 'Factura pendiente: se cancela y no se emite nota de crédito');
    t.alerts.length = 0;
    await retryInvoicing('v3');
    t.ok(/anulada/.test(t.lastAlert()), 'Una venta anulada no se puede facturar después');

    localStorage.removeItem(fiscalKey());
    t.eq(t.jsErrors, [], 'Sin errores de JavaScript');
});
