// Fusión de 3 vías: dos computadoras guardando cambios al mismo tiempo
defineTests(async (t) => {
    const P = (id, extra) => Object.assign({ id, sku: id, name: id, price: 100, cost: 50, stock: 10, stockWholesale: 0 }, extra || {});
    const clone = (x) => JSON.parse(JSON.stringify(x));
    const byId = (list, id) => (list || []).find(x => x.id === id);

    // 1. Ventas simultáneas del mismo producto
    {
        const base = { version: 1, products: [P('a')], sales: [] };
        const local = clone(base); local.products[0].stock = 8; local.sales.push({ id: 's1', total: 200 });
        const remote = clone(base); remote.version = 2; remote.products[0].stock = 7; remote.sales.push({ id: 's2', total: 300 });
        const m = mergeStates3Way(base, local, remote);
        t.eq(m.products[0].stock, 5, 'Ventas en dos PCs: se descuentan ambas (10 - 2 - 3 = 5)');
        t.eq(m.sales.map(s => s.id).sort(), ['s1', 's2'], 'Se conservan las ventas de las dos PCs');
        t.eq(m.version, 2, 'Queda la versión de la nube para el bloqueo optimista');
    }

    // 2. Una PC cambia el precio mientras la otra vende
    {
        const base = { products: [P('a')] };
        const local = clone(base); local.products[0].price = 120;
        const remote = clone(base); remote.products[0].stock = 9;
        const m = mergeStates3Way(base, local, remote);
        t.eq([m.products[0].price, m.products[0].stock], [120, 9], 'Precio nuevo de esta PC + venta de la otra');
    }

    // 3. Las dos cambian el mismo precio: gana la edición más reciente
    {
        const base = { products: [P('a', { updatedAt: 1000 })] };
        const local = clone(base); local.products[0].price = 150; local.products[0].updatedAt = 3000;
        const remote = clone(base); remote.products[0].price = 130; remote.products[0].updatedAt = 2000;
        t.eq(mergeStates3Way(base, local, remote).products[0].price, 150, 'Mismo campo editado en ambas: gana la edición más reciente (local)');
        local.products[0].updatedAt = 1500;
        t.eq(mergeStates3Way(base, local, remote).products[0].price, 130, 'Mismo campo editado en ambas: gana la edición más reciente (nube)');
    }

    // 4. Talles: ventas simultáneas de la misma combinación y de otra
    {
        const base = { products: [P('r', { stock: 5, variants: [{ id: 'v1', size: 'M', stock: 3 }, { id: 'v2', size: 'L', stock: 2 }] })] };
        const local = clone(base); local.products[0].variants[0].stock = 2; local.products[0].stock = 4;
        const remote = clone(base); remote.products[0].variants[0].stock = 1; remote.products[0].variants[1].stock = 1; remote.products[0].stock = 2;
        const m = mergeStates3Way(base, local, remote);
        t.eq(m.products[0].variants.map(v => v.stock), [0, 1], 'Talles: M 3-1-2 = 0, L 2-1 = 1');
        t.eq(m.products[0].stock, 1, 'Talles: el total se recalcula (0 + 1)');
    }

    // 5. Altas y bajas en cada PC
    {
        const base = { products: [P('a'), P('b'), P('c')] };
        const local = clone(base); local.products = local.products.filter(p => p.id !== 'a'); local.products.push(P('nuevoLocal'));
        const remote = clone(base); remote.products = remote.products.filter(p => p.id !== 'c');
        byId(remote.products, 'b').price = 999; remote.products.push(P('nuevoNube'));
        const m = mergeStates3Way(base, local, remote);
        t.eq(m.products.map(p => p.id).sort(), ['b', 'nuevoLocal', 'nuevoNube'], 'Se respetan bajas y altas de las dos PCs');
        t.eq(byId(m.products, 'b').price, 999, 'Se conserva la edición de la otra PC');
    }

    // 6. Cuenta corriente: cargos y pagos en dos PCs
    {
        const base = { customers: [{ id: 'c1', name: 'Juan', deuda: 1000, points: 10, ctaCteMovements: [{ id: 'm0', amount: 1000 }] }] };
        const local = clone(base); local.customers[0].deuda = 1500; local.customers[0].ctaCteMovements.push({ id: 'm1', amount: 500 });
        const remote = clone(base); remote.customers[0].deuda = 800; remote.customers[0].ctaCteMovements.push({ id: 'm2', amount: -200 });
        const m = mergeStates3Way(base, local, remote);
        t.eq(m.customers[0].deuda, 1300, 'Deuda: 1000 + 500 - 200 = 1300');
        t.eq(m.customers[0].ctaCteMovements.map(x => x.id).sort(), ['m0', 'm1', 'm2'], 'Movimientos de cuenta corriente de ambas PCs');
    }

    // 7. Anulación en una PC, venta nueva en la otra
    {
        const base = { sales: [{ id: 's0', status: 'completed', total: 100 }] };
        const local = clone(base); local.sales[0].status = 'voided';
        const remote = clone(base); remote.sales.push({ id: 's9', status: 'completed', total: 50 });
        const m = mergeStates3Way(base, local, remote);
        t.eq([byId(m.sales, 's0').status, m.sales.length], ['voided', 2], 'Anulación local + venta remota');
    }

    // 8. Configuración: cada PC cambia un dato distinto
    {
        const base = { settings: { whatsapp: '', storePhone: '', storeName: 'HD' } };
        const local = clone(base); local.settings.whatsapp = '+549111';
        const remote = clone(base); remote.settings.storePhone = '4444';
        const m = mergeStates3Way(base, local, remote);
        t.eq([m.settings.whatsapp, m.settings.storePhone, m.settings.storeName], ['+549111', '4444', 'HD'], 'Configuración: se combinan cambios distintos');
    }

    // 9. Integración con saveDatabase: colisión real -> fusiona y reintenta
    {
        t.resetState();
        const cloud = { version: 5, products: [P('a', { stock: 7 })], sales: [{ id: 'sNube' }], customers: [], settings: { storeName: 'T' } };
        const uploads = [];
        let call = 0;
        // Nube simulada: cada from() crea una consulta nueva (como el cliente real)
        const makeQuery = () => ({
            _mode: null,
            update(obj) { this._mode = 'update'; this._payload = obj.state; return this; },
            select() {
                if (this._mode === 'update') {
                    call++;
                    if (call === 1) return Promise.resolve({ data: [], error: null }); // colisión: otra PC guardó antes
                    uploads.push(JSON.parse(JSON.stringify(this._payload)));
                    return Promise.resolve({ data: [{}], error: null });
                }
                this._mode = 'select';
                return this;
            },
            eq() { return this; },
            single() { return Promise.resolve({ data: { state: JSON.parse(JSON.stringify(cloud)) }, error: null }); }
        });
        supabaseClient = { channel: () => ({ on() { return this; }, subscribe() { return this; } }), auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) }, from: () => makeQuery() };
        supabaseInitialized = true; isLocalOfflineMode = false; myStoreId = 'store-sync-test'; currentUserRole = 'admin';

        const base = { version: 4, products: [P('a', { stock: 10 })], sales: [], customers: [], settings: { storeName: 'T' } };
        setSyncBase(base);
        state = ensureStateProperties(clone(base));
        state.products[0].stock = 9;              // esta PC vendió 1
        state.sales.push({ id: 'sLocal' });
        await saveDatabase();
        const sent = uploads[0];
        t.ok(!!sent, 'Tras la colisión se reintenta y se sube el estado fusionado');
        if (sent) {
            t.eq(sent.products[0].stock, 6, 'Stock final: 10 - 1 (esta PC) - 3 (otra PC) = 6');
            t.eq(sent.sales.map(s => s.id).sort(), ['sLocal', 'sNube'], 'Se suben las ventas de ambas PCs');
            t.eq(sent.version, 6, 'La versión avanza sobre la de la nube');
        }
        t.eq(getSyncBase() && getSyncBase().version, 6, 'La base queda igual a lo que se subió');
    }
});
