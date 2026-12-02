// Funciones por tienda (Panel SaaS) y clave de Gemini solo en el servidor
defineTests(async (t) => {
    t.resetState();

    // --- Funciones por tienda ---
    currentUserProfile = { role: 'admin', stores: { name: 'Moto Repuestos Sur', features: { variants: true, inventoryPin: false } } };
    state.settings.storeName = 'Moto Repuestos Sur';
    t.eq(isVariantsFeatureAllowedForStore(), true, 'Talles activados desde el Panel SaaS en una tienda que no se llama HD Racing');
    t.eq(isInventoryPinRequiredForStore(), false, 'Código de inventario desactivado');
    t.eq(await requireInventoryAuth('prueba'), true, 'Sin código exigido, la acción se permite directo');

    currentUserProfile = { role: 'admin', stores: { name: 'HD racing', features: { variants: false } } };
    state.settings.storeName = 'HD racing';
    t.eq(isVariantsFeatureAllowedForStore(), false, 'La configuración por tienda manda sobre el nombre');
    t.eq(isInventoryPinRequiredForStore(), true, 'Si la función no está definida, se usa el nombre (compatibilidad)');

    currentUserProfile = { role: 'admin', stores: { name: 'HD racing' } };
    t.eq(isVariantsFeatureAllowedForStore(), true, 'Sin columna features (SQL sin ejecutar) sigue funcionando por nombre');

    // --- Clave de Gemini en modo nube ---
    const rpcCalls = [];
    const invokes = [];
    const fetches = [];
    const origFetch = window.fetch;
    window.fetch = (url, opts) => { fetches.push(String(url)); return origFetch(url, opts); };
    supabaseClient = {
        channel: () => ({ on() { return this; }, subscribe() { return this; } }),
        auth: { getSession: async () => ({ data: { session: null } }) },
        rpc: async (name, args) => { rpcCalls.push([name, args]); return { data: name === 'store_has_gemini_key' ? true : true, error: null }; },
        functions: { invoke: async (name, opts) => { invokes.push([name, opts]); return { data: { text: '{"proveedor":"X","items":[{"codigo":"A","descripcion":"Buzo","cantidad":2,"costo_unitario":100}]}' }, error: null }; } },
        from: () => ({ select() { return this; }, eq() { return this; }, single: async () => ({ data: null, error: null }) })
    };
    supabaseInitialized = true; isLocalOfflineMode = false; myStoreId = 'store-ia-test';

    t.eq(isCloudStoreSession(), true, 'Se detecta sesión en la nube');
    const input = document.getElementById('set-gemini-api-key');
    input.value = 'AIzaSyPRUEBA123';
    try { saveSettings({ preventDefault() {} }); } catch (e) { /* algunos campos de la pantalla pueden faltar */ }
    await t.wait(200);
    t.eq(state.settings.geminiApiKey, '', 'La clave NO queda en la configuración compartida de la tienda');
    t.ok(rpcCalls.some(([n, a]) => n === 'set_store_gemini_key' && a.new_key === 'AIzaSyPRUEBA123'), 'La clave se envía al servidor (set_store_gemini_key)');
    t.eq(input.value, '', 'El campo se vacía después de guardarla');

    const extracted = await callGeminiReceiptExtractor('data:image/png;base64,AAAA', 'image/png', '__server__');
    t.eq(invokes.length && invokes[0][0], 'gemini-extract', 'La lectura con IA pasa por la función del servidor');
    t.ok(invokes.length && !JSON.stringify(invokes[0][1]).includes('AIza'), 'La solicitud no lleva ninguna clave');
    t.ok(!fetches.some(u => u.includes('generativelanguage')), 'El navegador no llama directo a Google');
    t.eq(extracted && extracted.items && extracted.items[0].descripcion, 'Buzo', 'Se recibe el resultado de la IA');

    // Modo Local: sigue funcionando con la clave de esta PC
    isLocalOfflineMode = true;
    t.eq(isCloudStoreSession(), false, 'En Modo Local no se usa el servidor');
    window.fetch = origFetch;
});
