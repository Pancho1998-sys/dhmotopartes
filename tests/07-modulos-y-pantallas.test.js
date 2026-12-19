// El sistema dividido en módulos (js/*.js) carga completo y todas las pantallas funcionan
defineTests(async (t) => {
    // Una función representativa de cada módulo
    const porModulo = {
        '01-nucleo': 'productHasVariants',
        '02-inicio-y-sincronizacion': 'mergeStates3Way',
        '03-interfaz-general': 'openModal',
        '04-dashboard': 'renderSaasDashboard',
        '05-punto-de-venta': 'renderCart',
        '06-inventario': 'saveProduct',
        '07-clientes-y-proveedores': 'renderCustomers',
        '08-historial-de-ventas': 'voidSale',
        '09-configuracion-y-catalogo': 'saveSettings',
        '10-caja': 'setCashScope',
        '11-metricas': 'renderMetricas',
        '12-importacion-excel': 'confirmExcelImport',
        '13-recepcion-con-ia': 'callGeminiReceiptExtractor',
        '14-cajeros-y-panel-saas': 'saasResetStore',
        '15-carrito-catalogo': 'renderCatalogCart',
        '16-talles-y-combos': 'setVariantsEditorState',
        '17-reportes': 'renderReports',
        '18-respaldos-y-actualizacion': 'checkExeUpdateBanner',
        '19-reglas-fiscales': 'ReglasFiscales.determinarComprobante',
        '20-cobro-fiscal': 'prepararCobroFiscal',
        '21-mercado-pago': 'renderMpSettings'
    };
    const faltanReal = Object.entries(porModulo).filter(([, fn]) => { try { return typeof eval(fn) !== 'function'; } catch (e) { return true; } });
    t.eq(faltanReal.map(([m]) => m), [], 'Los módulos cargaron (cada uno expone sus funciones)');

    // Datos de ejemplo para que las pantallas tengan qué mostrar
    t.resetState();
    state.products.push({ id: 'p1', sku: 'A1', name: 'Bujía', category: 'Accesorios', cost: 1, price: 850, stock: 5, stockMin: 1, stockWholesale: 0, isCombo: false, isFractional: false, components: [] });
    state.customers.push({ id: 'c1', name: 'Juan', deuda: 100, points: 0, ctaCteMovements: [] });

    const pantallas = ['dashboard', 'pos', 'inventario', 'clientes', 'proveedores', 'historial', 'caja', 'metricas', 'reportes', 'configuracion', 'catalogo'];
    for (const p of pantallas) {
        window.location.hash = '#' + p;
        await t.wait(250);
    }
    const errores = t.jsErrors.slice();
    t.ok(true, `Se recorrieron ${pantallas.length} pantallas: ${pantallas.join(', ')}`);
    t.eq(errores, [], 'Sin errores de JavaScript al recorrerlas');
});
