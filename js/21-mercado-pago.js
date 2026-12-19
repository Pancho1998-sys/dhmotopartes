/* ==========================================================================
   MERCADO PAGO: cobro con QR en la caja
   --------------------------------------------------------------------------
   - Conexión de la cuenta de cada tienda (Configuración, o el panel SaaS
     para cualquier tienda). La clave queda solo en el servidor: el sistema
     habla con la función "mercadopago" y nunca la recibe de vuelta.
   - Cobro con QR: ver más abajo (cobroQrMp).
   ========================================================================== */
const mpEstado = { cargado: false, conectado: false, nickname: null, error: null };
let mpConexionStoreId = null; // tienda que se está conectando desde el panel SaaS (null = la propia)

const MP_PROVINCIAS = [
    'Buenos Aires', 'Capital Federal', 'Catamarca', 'Chaco', 'Chubut', 'Córdoba', 'Corrientes',
    'Entre Ríos', 'Formosa', 'Jujuy', 'La Pampa', 'La Rioja', 'Mendoza', 'Misiones', 'Neuquén',
    'Río Negro', 'Salta', 'San Juan', 'San Luis', 'Santa Cruz', 'Santa Fe', 'Santiago del Estero',
    'Tierra del Fuego', 'Tucumán'
];

function mpDisponible() {
    return typeof supabaseInitialized !== 'undefined' && supabaseInitialized &&
        typeof supabaseClient !== 'undefined' && supabaseClient;
}

/**
 * Llama a la función "mercadopago". Devuelve { ok, ...datos } o { ok:false, error }.
 * Si la función responde con error HTTP, lee el motivo del cuerpo.
 */
async function invocarMercadoPago(action, payload = {}) {
    if (!mpDisponible()) return { ok: false, error: 'Sin conexión con el servidor (modo local).' };
    try {
        let { data, error } = await supabaseClient.functions.invoke('mercadopago', { body: { action, ...payload } });
        if (error && error.context && typeof error.context.json === 'function') {
            try { data = await error.context.json(); } catch (e) { /* sin cuerpo JSON */ }
        }
        if (!data) return { ok: false, error: (error && error.message) || 'Respuesta vacía del servidor.' };
        if (data.ok === false || error) return { ok: false, error: data.error || 'Error de Mercado Pago.', ...data, ok: false };
        return data;
    } catch (e) {
        return { ok: false, error: e.message || String(e) };
    }
}

async function mpCargarEstado(force = false) {
    if (mpEstado.cargado && !force) return mpEstado;
    const r = await invocarMercadoPago('status');
    mpEstado.cargado = true;
    mpEstado.conectado = !!(r.ok && r.connected);
    mpEstado.nickname = r.ok ? (r.nickname || null) : null;
    mpEstado.error = r.ok ? null : r.error;
    return mpEstado;
}

// ---------------------------------------------------------------------------
// Configuración
// ---------------------------------------------------------------------------
async function renderMpSettings() {
    const panel = document.getElementById('config-mp-panel');
    if (!panel) return;
    // El Administrador SaaS conecta cada tienda desde el panel SaaS
    if (typeof currentUserRole !== 'undefined' && currentUserRole === 'saas_admin') {
        panel.style.display = 'none';
        return;
    }
    panel.style.display = '';
    const box = document.getElementById('mp-settings-status');
    const btnConnect = document.getElementById('mp-connect-btn');
    const btnTest = document.getElementById('mp-test-btn');
    const btnOff = document.getElementById('mp-disconnect-btn');
    if (!mpDisponible()) {
        box.className = 'mp-status-box';
        box.textContent = 'Disponible solo con la sesión en la nube iniciada.';
        btnConnect.style.display = 'none';
        btnTest.style.display = 'none';
        btnOff.style.display = 'none';
        return;
    }
    box.className = 'mp-status-box';
    box.textContent = 'Consultando...';
    const st = await mpCargarEstado(true);
    btnConnect.style.display = '';
    if (st.conectado) {
        box.className = 'mp-status-box is-ok';
        box.textContent = `✓ Conectado a la cuenta ${st.nickname || ''}`.trim();
        btnConnect.querySelector('span').textContent = 'Cambiar cuenta';
        btnTest.style.display = '';
        btnOff.style.display = '';
    } else {
        box.className = st.error ? 'mp-status-box is-error' : 'mp-status-box';
        box.textContent = st.error
            ? `No se pudo consultar: ${st.error}`
            : 'Sin conectar: el cobro con Mercado Pago es manual (se muestra el alias y se confirma a mano).';
        btnConnect.querySelector('span').textContent = 'Conectar cuenta';
        btnTest.style.display = 'none';
        btnOff.style.display = 'none';
    }
}

window.abrirConexionMp = function (storeId, storeName) {
    mpConexionStoreId = storeId || null;
    const $ = (id) => document.getElementById(id);
    const prov = $('mp-state-name');
    if (prov && !prov.options.length) {
        prov.innerHTML = '<option value="">Elegí...</option>' + MP_PROVINCIAS.map(p => `<option value="${p}">${p}</option>`).join('');
    }
    $('mp-connect-form').reset();
    $('mp-store-name').value = storeName || (state.settings && state.settings.storeName) || '';
    $('mp-connect-store-label').textContent = storeId ? `· ${storeName || storeId}` : '';
    $('mp-connect-error').style.display = 'none';
    openModal('modal-mp-connect');
};

window.guardarConexionMp = async function () {
    const $ = (id) => document.getElementById(id);
    const errBox = $('mp-connect-error');
    const btn = $('mp-connect-submit');
    const num = (v) => { const s = String(v || '').trim().replace(',', '.'); return s ? Number(s) : null; };
    const payload = {
        access_token: $('mp-access-token').value.trim(),
        store_name: $('mp-store-name').value.trim(),
        address: {
            street_name: $('mp-street-name').value.trim(),
            street_number: $('mp-street-number').value.trim(),
            city_name: $('mp-city-name').value.trim(),
            state_name: $('mp-state-name').value,
            latitude: num($('mp-latitude').value),
            longitude: num($('mp-longitude').value)
        }
    };
    if (mpConexionStoreId) payload.store_id = mpConexionStoreId;

    btn.disabled = true;
    btn.textContent = 'Conectando...';
    errBox.style.display = 'none';
    const r = await invocarMercadoPago('connect', payload);
    btn.disabled = false;
    btn.textContent = 'Conectar';
    $('mp-access-token').value = ''; // no dejar la clave en pantalla

    if (!r.ok) {
        errBox.textContent = r.error;
        errBox.style.display = '';
        return;
    }
    closeModal('modal-mp-connect');
    alert(`Mercado Pago conectado a la cuenta ${r.nickname || ''}.\nYa se puede cobrar con QR desde la caja.`);
    if (!mpConexionStoreId) renderMpSettings();
    mpConexionStoreId = null;
};

window.probarConexionMp = async function () {
    const st = await mpCargarEstado(true);
    await renderMpSettings();
    alert(st.conectado ? `La conexión con Mercado Pago funciona (cuenta ${st.nickname || ''}).` : `Mercado Pago no está conectado${st.error ? ': ' + st.error : '.'}`);
};

window.desconectarMp = async function (storeId, storeName) {
    const quien = storeName ? ` de ${storeName}` : '';
    if (!confirm(`¿Desconectar Mercado Pago${quien}?\n\nSe borra la clave guardada y el cobro con Mercado Pago vuelve a ser manual.`)) return;
    const r = await invocarMercadoPago('disconnect', storeId ? { store_id: storeId } : {});
    if (!r.ok) { alert('No se pudo desconectar: ' + r.error); return; }
    if (!storeId) renderMpSettings();
    alert('Mercado Pago desconectado.');
};

// Panel SaaS: estado de la tienda y opciones
window.saasMercadoPago = async function (storeId, storeName) {
    const r = await invocarMercadoPago('status', { store_id: storeId });
    if (!r.ok) { alert('No se pudo consultar Mercado Pago: ' + r.error); return; }
    if (r.connected) {
        const cambiar = confirm(`${storeName}: Mercado Pago conectado a la cuenta ${r.nickname || r.mp_user_id}.\n\nAceptar = conectar otra cuenta\nCancelar = ver opción de desconectar`);
        if (cambiar) return abrirConexionMp(storeId, storeName);
        return desconectarMp(storeId, storeName);
    }
    abrirConexionMp(storeId, storeName);
};
