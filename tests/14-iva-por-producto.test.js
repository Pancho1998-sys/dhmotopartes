// IVA por producto: Factura A/B con el IVA de cada alícuota; los centavos cierran exacto
defineTests(async (t) => {
    const R = window.ReglasFiscales;
    const suma = (r) => Math.round((r.imp_neto + r.imp_iva + r.imp_op_ex) * 100) / 100;

    let r = R.calcularImportes({ letra: 'B', total: 1210, lineas: [{ importe: 1210, alicuota: 5 }] });
    t.eq([r.imp_neto, r.imp_iva, r.iva], [1000, 210, [{ id: 5, base_imp: 1000, importe: 210 }]], 'Todo al 21%: neto 1000 + IVA 210');

    r = R.calcularImportes({ letra: 'A', total: 2315, lineas: [{ importe: 1210, alicuota: 5 }, { importe: 1105, alicuota: 4 }] });
    t.eq(r.iva, [{ id: 4, base_imp: 1000, importe: 105 }, { id: 5, base_imp: 1000, importe: 210 }], '21% y 10,5%: dos alícuotas discriminadas');
    t.eq([r.imp_neto, r.imp_iva, suma(r)], [2000, 315, 2315], 'Neto + IVA = total');

    r = R.calcularImportes({ letra: 'B', total: 1710, lineas: [{ importe: 1210, alicuota: 5 }, { importe: 500, alicuota: 'EX' }] });
    t.eq([r.imp_neto, r.imp_iva, r.imp_op_ex, suma(r)], [1000, 210, 500, 1710], 'Producto exento: va a operaciones exentas');

    // Descuento de la venta repartido entre alícuotas
    r = R.calcularImportes({ letra: 'A', total: 2083.5, lineas: [{ importe: 1210, alicuota: 5 }, { importe: 1105, alicuota: 4 }] });
    t.eq(suma(r), 2083.5, 'Con 10% de descuento los importes cierran con el total');
    t.ok(Math.abs(r.iva.find(a => a.id === 5).base_imp - 900) < 0.02 && Math.abs(r.iva.find(a => a.id === 4).base_imp - 900) < 0.02,
        'El descuento se reparte en proporción', JSON.stringify(r.iva));

    // Centavos difíciles
    r = R.calcularImportes({ letra: 'B', total: 999.99, lineas: [{ importe: 333.33, alicuota: 5 }, { importe: 333.33, alicuota: 4 }, { importe: 333.33, alicuota: 6 }] });
    t.eq(suma(r), 999.99, 'Tres alícuotas con centavos: cierra exacto');
    r.iva.forEach(a => {
        const pct = R.alicuotaDe(a.id).pct;
        t.ok(Math.abs(a.base_imp * pct / 100 - a.importe) < 0.05, `IVA ${pct}% coherente con su base`, JSON.stringify(a));
    });

    r = R.calcularImportes({ letra: 'C', total: 1210, lineas: [{ importe: 1210, alicuota: 5 }] });
    t.eq([r.imp_neto, r.imp_iva, r.iva], [1210, 0, []], 'Factura C: sin IVA discriminado');

    // Producto sin alícuota cargada = 21%
    const lineas = R.lineasDeVenta({ items: [{ id: 'a', price: 100, quantity: 2 }, { id: 'b', price: 50, quantity: 1 }] },
        [{ id: 'a', ivaAlicuota: 4 }, { id: 'b' }]);
    t.eq(lineas, [{ importe: 200, alicuota: 4 }, { importe: 50, alicuota: 5 }], 'Cada línea toma la alícuota de su producto (21% si no tiene)');

    // Formulario de producto
    t.resetState();
    const sel = document.getElementById('prod-iva-alicuota');
    t.eq([...sel.options].map(o => o.value), ['5', '4', '6', '8', '9', '3', 'EX'], 'El producto ofrece las alícuotas de ARCA');
    document.getElementById('inventory-add-product-btn').click();
    t.eq(sel.value, '5', 'Producto nuevo: 21% por defecto');
    document.getElementById('prod-name').value = 'Moto 110cc';
    document.getElementById('prod-cost').value = 1;
    document.getElementById('prod-price').value = 1105;
    document.getElementById('prod-price-wholesale').value = 1105;
    document.getElementById('prod-stock').value = 1;
    document.getElementById('prod-stock-min').value = 0;
    const cat = document.getElementById('prod-category');
    if (cat && cat.options.length > 1) cat.selectedIndex = 1;
    sel.value = '4';
    await saveProduct({ preventDefault() {} });
    const moto = state.products.find(p => p.name === 'Moto 110cc');
    t.eq(moto && moto.ivaAlicuota, 4, 'Se guarda la alícuota del producto (10,5%)');
    editProduct(moto.id);
    t.eq(sel.value, '4', 'Al editar se muestra la alícuota guardada');
    closeModal('modal-product', false);

    // Emisión: el facturador recibe y devuelve los importes por alícuota
    state.products.push({ id: 'casco', sku: 'C1', name: 'Casco', category: 'Accesorios', cost: 1, price: 1210, stock: 5, stockMin: 0, stockWholesale: 0, isCombo: false, isFractional: false, components: [] });
    const res = await new MockFacturador().emitirComprobante(
        { total: 2315, items: [{ id: 'casco', price: 1210, quantity: 1 }, { id: moto.id, price: 1105, quantity: 1 }] },
        { cuit: '20301234563', pos_number: 3, iva_condition: 'RI' });
    t.eq(res.importes && [res.importes.imp_neto, res.importes.imp_iva], [2000, 315], 'La factura emitida discrimina 21% y 10,5%');
    t.eq(t.jsErrors, [], 'Sin errores de JavaScript');
});
