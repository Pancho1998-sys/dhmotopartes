// Comprobante impreso: letra, emisor, receptor, IVA, CAE y QR de ARCA
defineTests(async (t) => {
    const fiscalKey = () => `dhmotopartes_fiscal_${(typeof myStoreId !== 'undefined' && myStoreId) ? myStoreId : 'local'}`;
    localStorage.setItem(fiscalKey(), JSON.stringify({ cuit: '20301234563', pos_number: 3, iva_condition: 'RI' }));
    window.facturador = new MockFacturador();
    const $ = (id) => document.getElementById(id);

    t.resetState();
    state.settings.storeTax = 0;
    state.products.push({ id: 'p1', sku: 'A1', name: 'Casco', category: 'Accesorios', cost: 1, price: 1210, stock: 50, stockMin: 1, stockWholesale: 0, isCombo: false, isFractional: false, components: [] });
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
    $('checkout-receptor-nombre').value = 'Taller <b>SRL</b>';
    $('checkout-receptor-cond-iva').dispatchEvent(new Event('change'));
    await processCheckout();
    await t.wait(1300);

    const venta = state.sales[state.sales.length - 1];
    t.eq([venta.estado_fiscal, venta.letra_comprobante], ['emitido', 'A'], 'Venta facturada con Factura A');
    t.eq(venta.emisor_fiscal, { cuit: '20301234563', iva_condition: 'RI', pos_number: 3 }, 'La venta guarda los datos del emisor');

    viewSaleDetail(venta.id);
    const ticket = $('receipt-modal-content');
    const txt = ticket.textContent.replace(/\s+/g, ' ');
    t.ok(/FACTURA A/.test(txt) && /Cód\. 001/.test(txt), 'El ticket muestra la letra y el código del comprobante', txt.slice(0, 300));
    t.ok(/CUIT: 20301234563/.test(txt) && /Responsable Inscripto/.test(txt), 'Muestra CUIT y condición del emisor');
    t.ok(/Taller <b>SRL<\/b>/.test(txt) && !ticket.querySelector('.ticket-fiscal b'), 'Muestra el receptor (sin interpretar HTML del nombre)');
    t.eq(venta.customerName, 'Taller <b>SRL</b>', 'El nombre del receptor cargado a mano queda como cliente de la venta');
    t.ok(!ticket.querySelector('.ticket-info b'), 'El nombre del cliente en el encabezado tampoco se interpreta como HTML');
    t.ok(/CUIT: 30712345671/.test(txt), 'Muestra el CUIT del receptor');
    t.ok(/Neto gravado: \$1000\.00/.test(txt) && /IVA 21%: \$210\.00/.test(txt), 'Factura A: IVA discriminado', txt);
    t.ok(new RegExp('CAE: ' + venta.cae).test(txt) && /Vto\. CAE/.test(txt), 'Muestra CAE y vencimiento');
    const img = ticket.querySelector('.ticket-qr img');
    t.ok(img && /^data:image\//.test(img.getAttribute('src')), 'Incluye el código QR (generado sin internet)');

    // Contenido del QR según la especificación de ARCA
    const url = ReglasFiscales.urlQrArca(venta);
    t.ok(url.startsWith('https://www.afip.gob.ar/fe/qr/?p='), 'El QR apunta al verificador de ARCA');
    const datos = JSON.parse(atob(url.split('?p=')[1]));
    t.eq([datos.ver, datos.cuit, datos.ptoVta, datos.tipoCmp, datos.importe, datos.moneda, datos.ctz, datos.tipoDocRec, datos.nroDocRec, datos.tipoCodAut, datos.codAut],
        [1, 20301234563, 3, 1, 1210, 'PES', 1, 80, 30712345671, 'E', Number(venta.cae)], 'El QR lleva los datos que pide ARCA');
    t.ok(/^\d{4}-\d{2}-\d{2}$/.test(datos.fecha) && datos.nroCmp > 0, 'Fecha AAAA-MM-DD y número de comprobante');
    closeModal('modal-receipt', false);

    // Factura B: IVA contenido
    const ventaB = { ...venta, id: 'vB', letra_comprobante: 'B', cbte_tipo: 6, receptor_fiscal: { condIva: 5, docTipo: 99, docNro: 0, nombre: 'Consumidor Final' } };
    state.sales.push(ventaB);
    viewSaleDetail('vB');
    const txtB = $('receipt-modal-content').textContent.replace(/\s+/g, ' ');
    t.ok(/FACTURA B/.test(txtB) && /IVA contenido: \$210\.00/.test(txtB), 'Factura B: muestra el IVA contenido', txtB);
    const datosB = JSON.parse(atob(ReglasFiscales.urlQrArca(ventaB).split('?p=')[1]));
    t.ok(!('tipoDocRec' in datosB), 'Consumidor final sin documento: el QR no lleva documento');
    closeModal('modal-receipt', false);

    // Venta facturada antes de este cambio (sin datos nuevos): se muestra igual, sin QR
    state.sales.push({ id: 'vieja', date: new Date().toISOString(), items: [{ id: 'p1', name: 'Casco', price: 100, quantity: 1 }], subtotal: 100, tax: 0, discount: 0, total: 100, paymentMethod: 'cash', amountReceived: 100, changeReturned: 0, status: 'completed', estado_fiscal: 'emitido', nro_comprobante: '0003-00000001', cae: '12345678901234', cae_vto: '2026-12-31' });
    viewSaleDetail('vieja');
    const txtV = $('receipt-modal-content').textContent;
    t.ok(/12345678901234/.test(txtV) && !$('receipt-modal-content').querySelector('.ticket-qr'), 'Venta vieja: muestra CAE, sin QR y sin errores');
    closeModal('modal-receipt', false);

    localStorage.removeItem(fiscalKey());
    t.eq(t.jsErrors, [], 'Sin errores de JavaScript');
});
