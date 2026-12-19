// Mercado Pago: conectar la cuenta de la tienda (la clave va solo al servidor)
defineTests(async (t) => {
    const llamadas = [];
    let conectado = false;
    let responder = null; // para simular errores de la función
    supabaseClient = {
        channel: () => ({ on() { return this; }, subscribe() { return this; } }),
        auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
        from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle() { return this; }, then(ok) { return Promise.resolve({ data: null, error: null }).then(ok); } }),
        rpc: async () => ({ data: null, error: null }),
        functions: {
            invoke: async (name, { body }) => {
                llamadas.push({ name, body: JSON.parse(JSON.stringify(body)) });
                if (responder) return responder(body);
                if (body.action === 'status') return { data: conectado ? { ok: true, connected: true, nickname: 'HDRACING' } : { ok: true, connected: false }, error: null };
                if (body.action === 'connect') { conectado = true; return { data: { ok: true, connected: true, nickname: 'HDRACING' }, error: null }; }
                if (body.action === 'disconnect') { conectado = false; return { data: { ok: true, connected: false }, error: null }; }
                return { data: { ok: false, error: 'Acción desconocida' }, error: null };
            }
        }
    };
    supabaseInitialized = true;
    isLocalOfflineMode = false;
    myStoreId = 'store-hd';
    currentUserRole = 'admin';
    const $ = (id) => document.getElementById(id);

    t.resetState();
    state.settings.storeName = 'HD Racing';
    await renderMpSettings();
    t.ok(/Sin conectar/.test($('mp-settings-status').textContent), 'Sin conectar: avisa que el cobro es manual', $('mp-settings-status').textContent);
    t.ok($('mp-disconnect-btn').style.display === 'none', 'Sin conectar no ofrece desconectar');

    abrirConexionMp();
    t.ok($('modal-mp-connect').classList.contains('active'), 'Se abre la ventana para conectar');
    t.eq($('mp-store-name').value, 'HD Racing', 'Propone el nombre de la tienda');
    t.ok([...$('mp-state-name').options].some(o => o.value === 'Córdoba'), 'Ofrece las provincias');
    $('mp-access-token').value = 'APP_USR-1234567890123456-abcdef';
    $('mp-street-name').value = 'Av. Colón';
    $('mp-street-number').value = '1234';
    $('mp-city-name').value = 'Córdoba';
    $('mp-state-name').value = 'Córdoba';
    $('mp-latitude').value = '-31,4135';
    await guardarConexionMp();
    await t.wait(50);
    const connect = llamadas.find(l => l.body.action === 'connect');
    t.ok(connect && connect.name === 'mercadopago', 'La conexión se hace con la función mercadopago del servidor');
    t.eq(connect && [connect.body.access_token, connect.body.address.city_name, connect.body.address.state_name, connect.body.address.latitude, connect.body.address.longitude],
        ['APP_USR-1234567890123456-abcdef', 'Córdoba', 'Córdoba', -31.4135, null], 'Manda la clave y la dirección (coordenadas opcionales)');
    t.eq($('mp-access-token').value, '', 'La clave no queda en pantalla');
    t.ok(!JSON.stringify(state).includes('APP_USR-1234567890123456'), 'La clave NO se guarda en los datos de la tienda');
    t.ok(!JSON.stringify(localStorage).includes('APP_USR-1234567890123456'), 'La clave NO queda en el navegador');
    t.ok(!$('modal-mp-connect').classList.contains('active') && /conectado/i.test(t.lastAlert()), 'Confirma la conexión');
    await t.wait(50);
    t.ok(/Conectado a la cuenta HDRACING/.test($('mp-settings-status').textContent), 'Configuración muestra la cuenta conectada', $('mp-settings-status').textContent);
    t.ok($('mp-disconnect-btn').style.display !== 'none', 'Ofrece desconectar');

    // Error de Mercado Pago: se muestra y la ventana queda abierta
    responder = (body) => body.action === 'connect'
        ? { data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { json: async () => ({ ok: false, error: 'Mercado Pago rechazó la clave de acceso (credencial inválida o vencida).' }) } } }
        : { data: { ok: true, connected: true, nickname: 'HDRACING' }, error: null };
    abrirConexionMp();
    $('mp-access-token').value = 'APP_USR-clave-incorrecta-000000';
    $('mp-street-name').value = 'Av. Colón';
    $('mp-street-number').value = '1234';
    $('mp-city-name').value = 'Córdoba';
    $('mp-state-name').value = 'Córdoba';
    await guardarConexionMp();
    t.ok($('modal-mp-connect').classList.contains('active') && /rechazó la clave/.test($('mp-connect-error').textContent), 'Clave rechazada: explica el motivo real', $('mp-connect-error').textContent);
    closeModal('modal-mp-connect', false);
    responder = null;

    // Desconectar
    await desconectarMp();
    await t.wait(50);
    t.ok(/Sin conectar/.test($('mp-settings-status').textContent), 'Al desconectar vuelve al cobro manual');

    // Panel SaaS: conecta otra tienda indicando cuál
    currentUserRole = 'saas_admin';
    await saasMercadoPago('store-otra', 'Otra Tienda');
    t.ok($('modal-mp-connect').classList.contains('active') && /Otra Tienda/.test($('mp-connect-store-label').textContent), 'SaaS: abre la conexión para esa tienda');
    $('mp-access-token').value = 'APP_USR-otra-clave-0000000000';
    $('mp-street-name').value = 'San Martín';
    $('mp-street-number').value = '10';
    $('mp-city-name').value = 'Rosario';
    $('mp-state-name').value = 'Santa Fe';
    await guardarConexionMp();
    t.eq(llamadas.filter(l => l.body.action === 'connect').pop().body.store_id, 'store-otra', 'SaaS: la conexión va a la tienda elegida');
    await renderMpSettings();
    t.eq($('config-mp-panel').style.display, 'none', 'El Administrador SaaS no ve el panel de su propia tienda (usa el panel SaaS)');

    t.eq(t.jsErrors, [], 'Sin errores de JavaScript');
});
