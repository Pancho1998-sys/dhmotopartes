// Venta y anulación de productos con talles/colores (stock por combinación)
defineTests(async (t) => {
    t.resetState();
    state.settings.storeName = 'HD racing';
    state.products.push({
        id: 'p_rem', sku: 'REM-HD', name: 'Remera HD', category: 'Accesorios', cost: 10000, price: 25000,
        priceWholesale: 20000, stock: 6, stockMin: 1, stockWholesale: 0, isCombo: false, isFractional: false, components: [],
        variants: [
            { id: 'v1', size: 'S', color: 'Negro', stock: 2 },
            { id: 'v2', size: 'M', color: 'Negro', stock: 3 },
            { id: 'v3', size: 'M', color: 'Rojo', stock: 0 },
            { id: 'v4', size: 'L', color: 'Rojo', stock: 1 }
        ]
    });
    const prod = () => state.products.find(p => p.id === 'p_rem');
    const stocks = () => prod().variants.map(v => v.stock).join(',') + '|' + prod().stock;

    // Clic en el producto abre el selector, no agrega al carrito
    const added = addCartItem('p_rem');
    t.eq(added, false, 'Clic en producto con talles no agrega directo');
    t.ok(document.getElementById('modal-variant-picker').classList.contains('active'), 'Se abre el selector de talle/color');
    const buttons = [...document.querySelectorAll('#variant-picker-list button')];
    t.eq(buttons.filter(b => b.disabled).length, 1, 'La combinación sin stock (M/Rojo) aparece deshabilitada');

    pickVariantForCart('v2');
    addCartItem('p_rem', true, 'v2');
    addCartItem('p_rem', true, 'v2');
    t.eq(state.cart[0].quantity, 3, 'Se pueden agregar hasta 3 de M/Negro');
    modifyCartItemQty('p_rem::v2', 1);
    t.eq(state.cart[0].quantity, 3, 'No deja superar el stock de la combinación');
    t.ok(/Stock máximo/.test(t.lastAlert()), 'Avisa stock máximo alcanzado', t.lastAlert());

    addCartItem('p_rem', true, 'v3');
    t.eq(state.cart.length, 1, 'No deja agregar una combinación sin stock');
    addCartItem('p_rem', true, 'v4');
    t.eq(state.cart.map(i => i.key), ['p_rem::v2', 'p_rem::v4'], 'Cada combinación es una línea distinta del carrito');
    t.eq(state.cart[0].name, 'Remera HD (M / Negro)', 'La línea muestra talle y color');

    // Cobro
    openCheckoutModal();
    document.getElementById('checkout-cash-received').value = 999999;
    const before = state.sales.length;
    await processCheckout();
    t.eq(state.sales.length - before, 1, 'Se registra la venta');
    t.eq(stocks(), '2,0,0,0|2', 'Descuenta stock solo de las combinaciones vendidas y recalcula el total');

    // Anulación
    activeReceiptId = state.sales[state.sales.length - 1].id;
    voidSale();
    t.eq(stocks(), '2,3,0,1|6', 'Al anular, el stock vuelve a las mismas combinaciones');
});
