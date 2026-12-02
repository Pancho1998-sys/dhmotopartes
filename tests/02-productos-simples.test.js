// Productos normales y fraccionables siguen funcionando como siempre
defineTests(async (t) => {
    t.resetState();
    state.products.push(
        { id: 'p_simple', sku: 'BUJ-1', name: 'Bujía', category: 'Accesorios', cost: 1, price: 850, stock: 5, stockMin: 1, stockWholesale: 0, isCombo: false, isFractional: false, components: [] },
        { id: 'p_frac', sku: 'ACE-1', name: 'Aceite suelto', category: 'Aceites', cost: 1, price: 2500, stock: 0.5, stockMin: 1, stockWholesale: 0, isCombo: false, isFractional: true, components: [] }
    );

    addCartItem('p_simple');
    addCartItem('p_simple');
    modifyCartItemQty('p_simple', 1);
    modifyCartItemQty('p_simple', -1);
    t.eq(state.cart.map(i => [getCartItemKey(i), i.quantity]), [['p_simple', 2]], 'Producto simple: agregar y modificar cantidad');

    addCartItem('p_frac');
    t.ok(document.getElementById('modal-fractional-qty').classList.contains('active'),
        'Fraccionable con menos de 1 unidad abre el modal (no se bloquea)');
    closeModal('modal-fractional-qty', false);

    openCheckoutModal();
    document.getElementById('checkout-cash-received').value = 99999;
    await processCheckout();
    t.eq(state.products.find(p => p.id === 'p_simple').stock, 3, 'El cobro descuenta el stock del producto simple');
});
