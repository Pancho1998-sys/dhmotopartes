// Protección de guardado en la nube: vacíos accidentales bloqueados,
// borrado confirmado del último producto permitido.
defineTests(async (t) => {
    t.resetState();
    const updates = [];
    const query = {
        update(obj) { updates.push(obj.state); return this; },
        eq() { return this; },
        select() { return Promise.resolve({ data: [{}], error: null }); }
    };
    // Nube simulada (nunca se conecta a Supabase real)
    supabaseClient = { channel: () => ({ on() { return this; }, subscribe() { return this; } }), auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) }, from: () => query };
    supabaseInitialized = true;
    isLocalOfflineMode = false;
    myStoreId = 'store-test';
    currentUserRole = 'admin';
    state.settings.storeName = 'Tienda Prueba';
    state.version = 5;

    state.products = [];
    await saveDatabase();
    t.eq(updates.length, 0, 'Un guardado vacío accidental NO se sube a la nube');

    state.products = [{ id: 'p1', sku: 'X', name: 'Buzo', price: 1, stock: 1 }];
    await deleteProduct('p1');
    await t.wait(300);
    t.eq(updates.length, 1, 'Borrar (con confirmación) el único producto SÍ se sube');
    t.eq(updates[0] && updates[0].products.length, 0, 'Lo que se sube tiene 0 productos');
    t.eq(window._allowEmptyAfterUserDelete, false, 'El permiso especial se apaga después de guardar');

    await saveDatabase();
    t.eq(updates.length, 1, 'Un guardado vacío posterior vuelve a bloquearse');
});
