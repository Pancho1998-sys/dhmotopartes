// Aviso visible cuando no se puede guardar en la nube
defineTests(async (t) => {
    t.resetState();
    let nextResult = null;
    const makeQuery = () => ({
        update() { return this; },
        eq() { return this; },
        select() { return Promise.resolve(nextResult); }
    });
    supabaseClient = { channel: () => ({ on() { return this; }, subscribe() { return this; } }), auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) }, from: () => makeQuery() };
    supabaseInitialized = true; isLocalOfflineMode = false; myStoreId = 'store-alert-test'; currentUserRole = 'admin';
    state.products = [{ id: 'p1', sku: 'X', name: 'Buzo', price: 1, stock: 1 }];
    state.version = 3;
    const bar = () => document.getElementById('cloud-save-alert');
    const visible = () => !!bar() && !bar().hidden;

    // La nube rechaza (por ejemplo una regla de seguridad)
    nextResult = { data: null, error: { message: 'BLOQUEADO: los cajeros no pueden modificar precios' } };
    await saveDatabase();
    t.ok(visible(), 'Si la nube rechaza el guardado, aparece el aviso');
    t.ok(visible() && /rechazó/.test(bar().textContent) && /cajeros/.test(bar().textContent), 'El aviso muestra el motivo del rechazo', visible() ? bar().textContent : '');
    t.eq(bar() && bar().style.background, 'rgb(185, 28, 28)', 'Rechazo = aviso rojo');
    t.eq(localStorage.getItem('dhmotopartes_needs_sync_store-alert-test'), 'true', 'Los cambios quedan marcados como pendientes');

    // Falla de red
    nextResult = { data: null, error: { message: 'TypeError: Failed to fetch' } };
    await saveDatabase();
    t.ok(visible() && /Sin conexión/.test(bar().textContent), 'Sin internet: aviso de conexión', visible() ? bar().textContent : '');
    t.eq(bar() && bar().style.background, 'rgb(180, 83, 9)', 'Sin internet = aviso amarillo');

    // Guardado exitoso: el aviso desaparece
    nextResult = { data: [{}], error: null };
    await saveDatabase();
    t.ok(!visible(), 'Al guardar bien, el aviso desaparece');

    // Intento de subir la tienda vacía
    state.products = [];
    await saveDatabase();
    t.ok(visible() && /vacía/.test(bar().textContent), 'Guardado vacío bloqueado: también avisa', visible() ? bar().textContent : '');
});
