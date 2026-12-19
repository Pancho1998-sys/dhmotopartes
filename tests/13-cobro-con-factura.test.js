// Cobro con factura: elegir A/B/C, receptor sin registrar y validación antes de cobrar
defineTests(async (t) => {
    const fiscalKey = () => `dhmotopartes_fiscal_${(typeof myStoreId !== 'undefined' && myStoreId) ? myStoreId : 'local'}`;
    const setEmisor = (iva) => localStorage.setItem(fiscalKey(), JSON.stringify({ cuit: '20301234563', pos_number: 3, iva_condition: iva }));
    window.facturador = new MockFacturador();

    t.resetState();
    state.settings.fiscalUmbralConsumidorFinal = null;
    state.products.push({ id: 'p1', sku: 'A1', name: 'Casco', category: 'Accesorios', cost: 1, price: 1000, stock: 50, stockMin: 1, stockWholesale: 0, isCombo: false, isFractional: false, components: [] });
    state.customers.push({ id: 'c_ri', name: 'Taller SRL', dni: '30712345671', doc_tipo: 80, cond_iva_receptor: 1 });

    const $ = (id) => document.getElementById(id);
    async function abrirCobro(customerId = '0') {
        state.cart = [];
        addCartItem('p1');
        renderCart();
        const sel = $('cart-customer-select');
        if (sel) sel.value = customerId;
        openCheckoutModal();
        await t.wait(150);
        $('checkout-emit-invoice').checked = true;
        $('checkout-emit-invoice').dispatchEvent(new Event('change'));
        $('checkout-cash-received').value = 99999;
    }
    const preview = () => $('checkout-invoice-preview').textContent;
    const set = (id, v, ev = 'change') => { $(id).value = v; $(id).dispatchEvent(new Event(ev)); };

    // Emisor Responsable Inscripto, venta sin cliente
    setEmisor('RI');
    await abrirCobro();
    t.ok($('checkout-invoice-panel').style.display !== 'none', 'Al tildar la factura aparece el panel de comprobante');
    t.eq([...$('checkout-invoice-letter').options].map(o => o.value), ['auto', 'A', 'B'], 'Tienda RI: se puede elegir Automático, A o B');
    t.ok(/Factura B a Consumidor Final/.test(preview()), 'Sin cliente: avisa que sale Factura B a Consumidor Final', preview());

    set('checkout-invoice-letter', 'A');
    t.ok(/corresponde Factura B/.test(preview()), 'Elegir A para consumidor final: avisa el error antes de cobrar', preview());
    const ventasAntes = state.sales.length;
    t.alerts.length = 0;
    await processCheckout();
    t.eq(state.sales.length, ventasAntes, 'Con datos fiscales incorrectos NO se registra la venta');
    t.ok(/No se puede emitir la factura/.test(t.lastAlert()), 'Explica por qué no se puede cobrar con factura');

    // Receptor con otros datos (sin registrarlo): Factura A
    set('checkout-receptor-mode', 'otro');
    t.ok($('checkout-receptor-other').style.display !== 'none', 'Con "Otros datos" aparecen los campos del receptor');
    set('checkout-receptor-doc-tipo', '80');
    set('checkout-receptor-doc-nro', '20-30123456-3', 'input');
    set('checkout-receptor-cond-iva', '6');
    set('checkout-receptor-nombre', 'Juan Mecánico', 'input');
    t.ok(/Se emitirá Factura A a Juan Mecánico/.test(preview()), 'Monotributista con CUIT: Factura A', preview());
    await processCheckout();
    await t.wait(1300);
    let venta = state.sales[state.sales.length - 1];
    t.eq([venta.estado_fiscal, venta.letra_comprobante, venta.cbte_tipo], ['emitido', 'A', 1], 'Se cobra y se emite la Factura A');
    t.eq(venta.receptor_fiscal && [venta.receptor_fiscal.docTipo, venta.receptor_fiscal.docNro, venta.receptor_fiscal.condIva, venta.receptor_fiscal.nombre],
        [80, 20301234563, 6, 'Juan Mecánico'], 'La venta guarda los datos del receptor facturado');

    // Cliente registrado RI -> automático A
    await abrirCobro('c_ri');
    t.eq($('checkout-receptor-mode').value, 'auto', 'Con cliente en el carrito, el receptor es ese cliente');
    t.ok(/Factura A a Taller SRL/.test(preview()), 'Cliente RI registrado: Factura A automática', preview());
    closeModal('modal-checkout', false);

    // Límite de consumidor final
    state.settings.fiscalUmbralConsumidorFinal = 500;
    await abrirCobro();
    t.ok(/identificar al comprador/.test(preview()), 'Desde el límite configurado, consumidor final sin documento: pide identificarlo', preview());
    set('checkout-receptor-mode', 'otro');
    set('checkout-receptor-doc-tipo', '96');
    set('checkout-receptor-doc-nro', '30123456', 'input');
    set('checkout-receptor-cond-iva', '5');
    t.ok(/Se emitirá Factura B/.test(preview()), 'Con DNI cargado: Factura B permitida', preview());
    closeModal('modal-checkout', false);
    state.settings.fiscalUmbralConsumidorFinal = null;

    // Tienda monotributista: solo C
    setEmisor('MT');
    await abrirCobro('c_ri');
    t.eq([...$('checkout-invoice-letter').options].map(o => o.value), ['auto', 'C'], 'Tienda monotributista: solo Factura C');
    t.ok(/Factura C/.test(preview()), 'Aun a un cliente RI le sale Factura C', preview());
    await processCheckout();
    await t.wait(1300);
    venta = state.sales[state.sales.length - 1];
    t.eq([venta.estado_fiscal, venta.letra_comprobante], ['emitido', 'C'], 'Se emite la Factura C');

    // Sin factura: no cambia nada
    await abrirCobro();
    $('checkout-emit-invoice').checked = false;
    $('checkout-emit-invoice').dispatchEvent(new Event('change'));
    t.ok($('checkout-invoice-panel').style.display === 'none', 'Sin factura: el panel se oculta');
    await processCheckout();
    venta = state.sales[state.sales.length - 1];
    t.eq([venta.estado_fiscal, venta.receptor], ['no_requerido', undefined], 'Venta sin factura: como siempre');

    localStorage.removeItem(fiscalKey());
    t.eq(t.jsErrors, [], 'Sin errores de JavaScript');
});
