// Con el almacenamiento del navegador lleno (varias tiendas grandes en la misma PC),
// la tienda igual tiene que cargar desde la nube y poder guardar.
defineTests(async (t) => {
    const fotos = 'data:image/jpeg;base64,' + 'A'.repeat(30000);
    const nube = {
        version: 7,
        products: Array.from({ length: 63 }, (_, i) => ({ id: 'p' + i, sku: 'S' + i, name: 'Producto ' + i, category: 'Indumentaria', cost: 1, price: 100, stock: 3, stockMin: 1, stockWholesale: 0, isCombo: false, components: [], image: fotos })),
        sales: [], customers: [], cashMovements: [], suppliers: [],
        settings: { storeName: 'HD racing', categories: ['Indumentaria'] }
    };
    const updates = [];
    function query(table) {
        let op = 'select';
        const q = {
            select() { return q; }, eq() { return q; }, order() { return q; }, limit() { return q; },
            gte() { return q; }, lt() { return q; }, delete() { op = 'delete'; return q; },
            insert() { op = 'insert'; return q; }, upsert() { op = 'insert'; return q; },
            update(obj) { op = 'update'; if (table === 'store_states') updates.push(obj.state); return q; },
            single() { return q; }, maybeSingle() { return q; },
            then(ok, ko) {
                let data = null;
                if (table === 'store_states' && op === 'select') data = { state: JSON.parse(JSON.stringify(nube)) };
                if (op === 'update') data = [{}];
                return Promise.resolve({ data, error: null }).then(ok, ko);
            }
        };
        return q;
    }
    function conectarNube(storeId) {
        supabaseClient = {
            channel: () => ({ on() { return this; }, subscribe() { return this; } }),
            auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
            from: (tb) => query(tb),
            rpc: async () => ({ data: null, error: null }),
            functions: { invoke: async () => ({ data: null, error: null }) }
        };
        supabaseInitialized = true;
        isLocalOfflineMode = false;
        supabaseSyncActive = false;
        myStoreId = storeId;
        currentUserRole = 'admin';
    }
    function llenarHasta(prefijo) {
        const trozo = 'x'.repeat(256 * 1024);
        let n = 0;
        try { for (; n < 200; n++) localStorage.setItem(prefijo + n, trozo); } catch (e) { /* lleno */ }
        return n;
    }

    // A) Lleno con la copia de OTRA tienda (recuperable de la nube)
    localStorage.clear();
    llenarHasta('dhmotopartes_db_otra-tienda-');
    conectarNube('hd-racing');
    await loadDatabase();
    t.eq(state.products.length, 63, 'A) Con el navegador lleno, la tienda carga sus 63 productos de la nube');
    t.ok(localStorage.getItem('dhmotopartes_db_hd-racing'), 'A) Se liberó espacio de copias de otras tiendas y quedó la copia local');

    // B) Lleno con datos que NO se pueden borrar (copia de Modo Local)
    localStorage.clear();
    llenarHasta('dhmotopartes_db');           // la primera clave es 'dhmotopartes_db0', ...
    localStorage.setItem('dhmotopartes_needs_sync_otra', 'true');
    conectarNube('hd-racing');
    await loadDatabase();
    t.eq(state.products.length, 63, 'B) Aunque no entre la copia local, la tienda carga igual de la nube');
    t.ok(localStorage.getItem('dhmotopartes_db0'), 'B) No se borraron datos ajenos que no se pueden recuperar');

    state.products[0].stock = 99;
    await saveDatabase();
    t.eq(updates.length, 1, 'B) Con el navegador lleno, el guardado igual se sube a la nube');
    t.eq(updates[0] && updates[0].products[0].stock, 99, 'B) Se sube el cambio hecho');

    localStorage.clear();
});
