// Cajero: crear, editar o eliminar productos solo con el código del administrador,
// verificado en el servidor. Panel SaaS: cambiar el código de cada empresa.
defineTests(async (t) => {
    const CODIGO = '4821';
    const rpcCalls = [];
    let bloqueado = false;
    let sinCodigo = false;
    let intentos = 0;
    const updates = [];

    function query() {
        let op = 'select';
        const q = {
            select() { return q; }, eq() { return q; }, order() { return q; }, limit() { return q; },
            insert() { op = 'insert'; return q; }, upsert() { op = 'insert'; return q; },
            update(obj) { op = 'update'; if (obj && obj.state) updates.push(obj.state); return q; },
            single() { return q; }, maybeSingle() { return q; },
            then(ok, ko) { return Promise.resolve({ data: op === 'update' ? [{}] : null, error: null }).then(ok, ko); }
        };
        return q;
    }
    function conectar(rol) {
        supabaseClient = {
            channel: () => ({ on() { return this; }, subscribe() { return this; } }),
            auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
            from: () => query(),
            functions: { invoke: async () => ({ data: null, error: null }) },
            rpc: async (fn, args) => {
                rpcCalls.push({ fn, args });
                if (fn !== 'request_inventory_authorization') return { data: null, error: null };
                if (sinCodigo) return { data: { ok: false, error: 'SIN_CODIGO' }, error: null };
                if (bloqueado) return { data: { ok: false, error: 'BLOQUEADO', seconds: 240 }, error: null };
                if (args.pin === CODIGO) { intentos = 0; return { data: { ok: true }, error: null }; }
                intentos++;
                return { data: { ok: false, error: 'INCORRECTO', remaining: 5 - intentos }, error: null };
            }
        };
        supabaseInitialized = true;
        isLocalOfflineMode = false;
        myStoreId = 'store-hd';
        currentUserRole = rol;
        currentUserProfile = { role: rol, stores: { name: 'HD racing', features: { variants: true, inventoryPin: true } } };
    }
    const input = () => document.getElementById('inventory-auth-pin-input');
    const errorTxt = () => document.getElementById('inventory-auth-error').textContent;
    const modalAbierto = () => document.getElementById('modal-inventory-auth').classList.contains('active');
    async function escribir(pin) {
        input().value = pin;
        document.getElementById('inventory-auth-form').dispatchEvent(new Event('submit', { cancelable: true }));
        await t.wait(60);
    }
    const lastAuth = () => [...rpcCalls].reverse().find(c => c.fn === 'request_inventory_authorization');

    t.resetState();
    state.products.push({ id: 'p1', sku: 'REM-1', name: 'Remera Alpinestars', category: 'Indumentaria', cost: 5000, price: 15000, priceWholesale: 12000, stock: 4, stockMin: 1, stockWholesale: 0, stockMinWholesale: 0, isCombo: false, isFractional: false, components: [] });
    state.version = 3;

    // ---- Cajero en la nube ----
    conectar('cajero');

    // Eliminar: código incorrecto, después el correcto
    let p = deleteProduct('p1');
    await t.wait(60);
    t.ok(modalAbierto(), 'Cajero que elimina un producto: se abre la ventana de autorización');
    t.ok(/administrador/i.test(document.getElementById('inventory-auth-action-label').textContent), 'La ventana le pide el código al administrador');
    await escribir('0000');
    t.ok(modalAbierto() && /incorrecto/i.test(errorTxt()), 'Código incorrecto: avisa y deja reintentar', errorTxt());
    t.ok(/Quedan 4 intentos/.test(errorTxt()), 'Muestra los intentos que quedan', errorTxt());
    t.eq(state.products.length, 1, 'Con el código incorrecto no se elimina nada');
    await escribir(CODIGO);
    await p;
    await t.wait(100);
    t.eq(lastAuth().args, { pin: CODIGO, action: 'delete', product_id: 'p1', product_name: 'Remera Alpinestars' },
        'El servidor recibe el código, la acción y el producto exacto');
    t.eq(state.products.length, 0, 'Con el código correcto se elimina');
    t.ok(updates.length >= 1 && updates[updates.length - 1].products.length === 0, 'El cambio se sube a la nube');

    // Crear: la autorización es para el MISMO id que se guarda
    document.getElementById('inventory-add-product-btn').click();
    document.getElementById('prod-name').value = 'Guantes 100% Racing';
    document.getElementById('prod-price').value = 30000;
    document.getElementById('prod-price-wholesale').value = 25000;
    document.getElementById('prod-stock').value = 2;
    document.getElementById('prod-stock-min').value = 1;
    const cat = document.getElementById('prod-category');
    if (cat && cat.options.length > 1) cat.selectedIndex = 1;
    p = saveProduct({ preventDefault() {} });
    await t.wait(60);
    await escribir(CODIGO);
    await p;
    const creado = state.products.find(x => x.name === 'Guantes 100% Racing');
    t.ok(!!creado, 'Cajero con autorización: se crea el producto');
    t.eq(lastAuth().args.action, 'create', 'Se pidió autorización para crear');
    t.eq(lastAuth().args.product_id, creado && creado.id, 'La autorización es para el id exacto del producto creado');
    t.eq(creado && creado.cost, 0, 'El costo (oculto para el cajero) queda en 0 al crear');

    // Editar precio
    p = editProduct(creado.id);
    await t.wait(60);
    document.getElementById('prod-price').value = 32000;
    p = saveProduct({ preventDefault() {} });
    await t.wait(60);
    await escribir(CODIGO);
    await p;
    t.eq(state.products.find(x => x.id === creado.id).price, 32000, 'Cajero con autorización: se cambia el precio');
    t.eq([lastAuth().args.action, lastAuth().args.product_id], ['edit', creado.id], 'Se pidió autorización para editar ESE producto');

    // Cancelar no cambia nada
    p = deleteProduct(creado.id);
    await t.wait(60);
    document.getElementById('inventory-auth-cancel-btn').click();
    await p;
    t.ok(state.products.some(x => x.id === creado.id), 'Si se cancela la autorización, no se elimina');

    // Bloqueado por intentos
    bloqueado = true;
    p = deleteProduct(creado.id);
    await t.wait(60);
    await escribir('1111');
    t.ok(/bloqueada por 4 minutos/i.test(errorTxt()) && input().disabled, 'Bloqueado: avisa los minutos y no deja seguir probando', errorTxt());
    document.getElementById('inventory-auth-cancel-btn').click();
    await p;
    bloqueado = false;

    // Tienda sin código: el cajero no puede
    sinCodigo = true;
    p = deleteProduct(creado.id);
    await t.wait(60);
    await escribir('1234');
    t.ok(/Administrador SaaS/.test(errorTxt()), 'Tienda sin código: al cajero le indica que lo configure el Administrador SaaS', errorTxt());
    document.getElementById('inventory-auth-cancel-btn').click();
    await p;
    t.ok(state.products.some(x => x.id === creado.id), 'Sin código no se elimina');

    // ---- Administrador en la nube ----
    conectar('admin');
    p = requireInventoryAuth('prueba', { action: 'edit', productId: 'x' });
    await t.wait(60);
    await escribir('lo-que-sea');
    t.eq(await p, true, 'Administrador en tienda sin código configurado: puede trabajar');
    sinCodigo = false;
    p = requireInventoryAuth('prueba', { action: 'edit', productId: 'x' });
    await t.wait(60);
    t.ok(modalAbierto(), 'Administrador con "Exigir código" activado: se le pide el código');
    await escribir(CODIGO);
    t.eq(await p, true, 'Administrador con el código correcto: autorizado');
    currentUserProfile.stores.features.inventoryPin = false;
    const antes = rpcCalls.length;
    t.eq(await requireInventoryAuth('prueba'), true, 'Administrador sin "Exigir código": no se le pide nada');
    t.eq(rpcCalls.length, antes, 'Y no se consulta al servidor');

    // ---- Pantallas del cajero ----
    conectar('cajero');
    window.location.hash = '#inventario';
    await t.wait(300);
    t.eq(window.location.hash, '#inventario', 'Cajero en la nube: puede entrar al Inventario');
    t.ok(document.body.classList.contains('role-cajero'), 'Se marca la sesión como cajero');
    const oculto = (el) => !el || getComputedStyle(el).display === 'none';
    t.ok(oculto(document.getElementById('btn-reception-ai')), 'Cajero: no ve "Escanear con IA"');
    t.ok(oculto(document.getElementById('inventory-export-excel')), 'Cajero: no ve "Exportar Excel"');
    t.ok(oculto(document.querySelector('#inventory-table th:nth-child(4)')), 'Cajero: no ve la columna de costo');
    t.ok(!oculto(document.getElementById('inventory-add-product-btn')), 'Cajero: sí ve "Nuevo Producto"');

    isLocalOfflineMode = true;
    window.location.hash = '#pos';
    await t.wait(200);
    window.location.hash = '#inventario';
    await t.wait(300);
    t.eq(window.location.hash, '#pos', 'Cajero en Modo Local (sin servidor que verifique): no entra al Inventario');
    isLocalOfflineMode = false;

    // El código nunca se guarda en la configuración compartida de la tienda
    conectar('admin');
    state.settings.inventoryAuthPin = '9999';
    saveSettings({ preventDefault() {} });
    await t.wait(100);
    t.ok(!('inventoryAuthPin' in state.settings), 'En la nube el código no queda en la configuración de la tienda');

    // ---- Panel SaaS ----
    conectar('saas_admin');
    window.loadSaasStores = async () => {};
    const respuestas = ['ab12cd', 'ab12cd'];
    window.prompt = () => respuestas.shift();
    rpcCalls.length = 0;
    await saasSetInventoryPin('store-hd', 'HD racing');
    const setPin = rpcCalls.find(c => c.fn === 'saas_set_store_inventory_pin');
    t.eq(setPin && setPin.args, { target_store_id: 'store-hd', new_pin: 'ab12cd' }, 'Panel SaaS: cambia el código de esa empresa');

    const distintos = ['ab12cd', 'ab12ce'];
    window.prompt = () => distintos.shift();
    rpcCalls.length = 0;
    await saasSetInventoryPin('store-hd', 'HD racing');
    t.eq(rpcCalls.length, 0, 'Panel SaaS: si el código repetido no coincide, no se cambia');

    window.prompt = () => '12';
    await saasSetInventoryPin('store-hd', 'HD racing');
    t.eq(rpcCalls.length, 0, 'Panel SaaS: un código de menos de 4 caracteres se rechaza');
    window.prompt = () => null;

    t.eq(t.jsErrors, [], 'Sin errores de JavaScript');
});
