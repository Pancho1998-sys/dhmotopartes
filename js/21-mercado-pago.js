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
    mpEstado.cargado = !!r.ok; // si falló (sin internet), se vuelve a consultar la próxima vez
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

// ---------------------------------------------------------------------------
// Cobro con QR en la caja
// ---------------------------------------------------------------------------
let MP_POLL_MS = 2500; // cada cuánto se pregunta si el cliente ya pagó
const qrMp = { activo: false, orderId: null, amount: 0, description: '', resolve: null, timer: null, expiresAt: 0, consultando: false };

function qrMpEls() {
    return {
        modal: document.getElementById('modal-mp-qr'),
        amount: document.getElementById('mp-qr-amount'),
        image: document.getElementById('mp-qr-image'),
        status: document.getElementById('mp-qr-status'),
        timer: document.getElementById('mp-qr-timer'),
        retry: document.getElementById('mp-qr-retry-btn'),
        manual: document.getElementById('mp-qr-manual-btn'),
        check: document.getElementById('mp-qr-check-btn')
    };
}

function qrMpEstado(texto, tipo) {
    const el = qrMpEls();
    el.status.className = 'mp-qr-status' + (tipo ? ' is-' + tipo : '');
    el.status.textContent = texto;
}

// Aviso en el cobro: con Mercado Pago conectado, al confirmar sale el QR
function actualizarAvisoQrMp(usaMercadoPago) {
    const hint = document.getElementById('checkout-mp-qr-hint');
    if (hint) hint.style.display = usaMercadoPago && mpEstado.conectado ? '' : 'none';
}

/**
 * Muestra el QR por el monto y espera. Resuelve con:
 *   { ok: true, pago: { order_id, payment_id, payment_method, amount } }  -> el cliente pagó
 *   { ok: false, motivo: 'cancelado' }  -> no se cobra (no registrar la venta)
 *   { ok: false, motivo: 'manual' }     -> se cobró por otro medio, confirmado por el cajero
 */
function cobrarConQrMp(amount, description) {
    return new Promise((resolve) => {
        qrMp.activo = true;
        qrMp.resolve = resolve;
        qrMp.amount = Math.round(amount * 100) / 100;
        qrMp.description = description || 'Compra';
        qrMp.orderId = null;
        openModal('modal-mp-qr');
        generarQrMp();
    });
}

async function generarQrMp() {
    const el = qrMpEls();
    const currency = (state.settings && state.settings.currency) || '$';
    clearTimeout(qrMp.timer);
    el.amount.textContent = `${currency}${qrMp.amount.toFixed(2)}`;
    el.image.innerHTML = '';
    el.timer.textContent = '';
    el.retry.style.display = 'none';
    el.manual.style.display = 'none';
    el.check.style.display = 'none';
    qrMpEstado('Generando QR...', 'wait');

    const r = await invocarMercadoPago('create_order', { amount: qrMp.amount, description: qrMp.description });
    if (!qrMp.activo) {
        // El cajero cerró mientras se generaba: no dejar un QR cobrable suelto
        if (r.ok && r.order_id) invocarMercadoPago('cancel_order', { order_id: r.order_id });
        return;
    }
    if (!r.ok) {
        qrMpEstado(`No se pudo generar el QR: ${r.message || r.error}`, 'error');
        el.retry.style.display = '';
        el.manual.style.display = '';
        return;
    }
    qrMp.orderId = r.order_id;
    qrMp.expiresAt = Date.now() + (Number(r.expires_in) || 600) * 1000;
    try {
        const qr = qrcode(0, 'M');
        qr.addData(r.qr_data);
        qr.make();
        el.image.innerHTML = qr.createImgTag(5, 8, 'QR de Mercado Pago');
    } catch (e) {
        el.image.textContent = 'No se pudo dibujar el QR.';
    }
    el.check.style.display = '';
    qrMpEstado('Esperando que el cliente escanee y pague...', 'wait');
    programarConsultaQrMp();
}

function programarConsultaQrMp() {
    clearTimeout(qrMp.timer);
    qrMp.timer = setTimeout(() => consultarQrMp(), MP_POLL_MS);
}

function actualizarTimerQrMp() {
    const el = qrMpEls();
    const seg = Math.max(0, Math.round((qrMp.expiresAt - Date.now()) / 1000));
    el.timer.textContent = seg > 0 ? `El QR vence en ${Math.floor(seg / 60)}:${String(seg % 60).padStart(2, '0')}` : '';
}

async function consultarQrMp() {
    if (!qrMp.activo || !qrMp.orderId) return;
    // Cerrado con Escape u otro atajo: se cancela el cobro
    if (!qrMpEls().modal.classList.contains('active')) return cancelarQrMp();
    if (qrMp.consultando) return;
    qrMp.consultando = true;
    const r = await invocarMercadoPago('order_status', { order_id: qrMp.orderId });
    qrMp.consultando = false;
    if (!qrMp.activo) return;
    actualizarTimerQrMp();

    if (r.ok && r.paid) return pagoAprobadoQrMp(r);
    if (r.ok && ['expired', 'canceled', 'failed'].includes(r.status)) {
        const el = qrMpEls();
        qrMpEstado(r.status === 'expired' ? 'El QR venció sin que se pagara.' : 'El cobro fue cancelado o rechazado.', 'error');
        el.image.innerHTML = '';
        el.check.style.display = 'none';
        el.retry.style.display = '';
        el.manual.style.display = '';
        return;
    }
    if (!r.ok) qrMpEstado('Sin respuesta de Mercado Pago, reintentando...', 'wait');
    else qrMpEstado('Esperando que el cliente escanee y pague...', 'wait');
    programarConsultaQrMp();
}

function pagoAprobadoQrMp(r) {
    qrMpEstado('✓ Pago aprobado', 'ok');
    if (typeof playScanSound === 'function') playScanSound('success');
    finalizarQrMp({
        ok: true,
        pago: {
            order_id: r.order_id || qrMp.orderId,
            payment_id: r.payment_id || null,
            payment_method: r.payment_method || null,
            amount: Number(r.amount) || qrMp.amount
        }
    });
}

function finalizarQrMp(resultado) {
    qrMp.activo = false;
    clearTimeout(qrMp.timer);
    closeModal('modal-mp-qr', false);
    const resolve = qrMp.resolve;
    qrMp.resolve = null;
    if (resolve) resolve(resultado);
}

window.verificarQrMp = function () {
    clearTimeout(qrMp.timer);
    consultarQrMp();
};

window.reintentarQrMp = function () {
    if (!qrMp.activo) return;
    generarQrMp();
};

window.cancelarQrMp = async function () {
    if (!qrMp.activo) { closeModal('modal-mp-qr', false); return; }
    clearTimeout(qrMp.timer);
    if (qrMp.orderId) {
        qrMpEstado('Cancelando el QR...', 'wait');
        const r = await invocarMercadoPago('cancel_order', { order_id: qrMp.orderId });
        if (!qrMp.activo) return;
        if (r.ok && r.paid) {
            alert('El cliente ya había pagado: se registra la venta.');
            return pagoAprobadoQrMp(r);
        }
        if (!r.ok && !confirm(`No se pudo confirmar la cancelación con Mercado Pago (${r.error}).\n\nSi el cliente llega a pagar, el pago va a figurar en Mercado Pago.\n¿Cerrar el cobro de todos modos?`)) {
            if (!qrMpEls().modal.classList.contains('active')) openModal('modal-mp-qr');
            programarConsultaQrMp();
            return;
        }
    }
    finalizarQrMp({ ok: false, motivo: 'cancelado' });
};

window.cobroManualMp = function () {
    const currency = (state.settings && state.settings.currency) || '$';
    if (!confirm(`¿Confirmás que el cliente pagó ${currency}${qrMp.amount.toFixed(2)} por otro medio (alias o transferencia)?\n\nLa venta se registra como Mercado Pago sin verificación automática.`)) return;
    finalizarQrMp({ ok: false, motivo: 'manual' });
};

// ---------------------------------------------------------------------------
// Conciliación: cobros PAGADOS que no quedaron en ninguna venta
// (se cerró el cobro, se cortó internet o se cerró el sistema justo al pagar)
// ---------------------------------------------------------------------------
let mpUltimaRevision = 0;
let mpCobrosSinVenta = [];

async function mpRevisarCobrosSinVenta(force = false) {
    const banner = document.getElementById('mp-pendientes-banner');
    if (!banner || !mpDisponible()) return;
    if (typeof currentUserRole !== 'undefined' && currentUserRole === 'saas_admin') { banner.style.display = 'none'; return; }
    if (!force && Date.now() - mpUltimaRevision < 60000) return renderMpPendientes();
    mpUltimaRevision = Date.now();
    const st = await mpCargarEstado();
    if (!st.conectado) { mpCobrosSinVenta = []; return renderMpPendientes(); }
    const r = await invocarMercadoPago('reconcile');
    if (r.ok) mpCobrosSinVenta = Array.isArray(r.orders) ? r.orders : [];
    renderMpPendientes();
}

function renderMpPendientes() {
    const banner = document.getElementById('mp-pendientes-banner');
    if (!banner) return;
    if (!mpCobrosSinVenta.length) { banner.style.display = 'none'; banner.innerHTML = ''; return; }
    const currency = (state.settings && state.settings.currency) || '$';
    const esAdmin = typeof currentUserRole === 'undefined' || ['admin', 'superadmin'].includes(currentUserRole);
    const limpio = (v) => String(v || '').replace(/[^A-Za-z0-9_-]/g, '');
    const filas = mpCobrosSinVenta.map(o => `
        <tr>
            <td>${new Date(o.created_at).toLocaleString('es-AR')}</td>
            <td style="font-weight: 700;">${currency}${(Number(o.amount) || 0).toFixed(2)}</td>
            <td>Op. ${limpio(o.payment_id || o.order_id)}</td>
            <td style="text-align: right; white-space: nowrap;">
                ${esAdmin ? `<button class="btn btn-danger btn-outline" style="padding: 2px 8px; font-size: 12px;" data-order="${limpio(o.order_id)}" onclick="mpDevolverCobroSinVenta(this.dataset.order)">Devolver</button>
                <button class="btn btn-secondary btn-outline" style="padding: 2px 8px; font-size: 12px;" data-order="${limpio(o.order_id)}" onclick="mpMarcarRevisado(this.dataset.order)">Ya lo resolví</button>` : ''}
            </td>
        </tr>`).join('');
    banner.innerHTML = `
        <strong>⚠️ ${mpCobrosSinVenta.length === 1 ? 'Hay 1 cobro' : `Hay ${mpCobrosSinVenta.length} cobros`} de Mercado Pago pagado${mpCobrosSinVenta.length === 1 ? '' : 's'} que no quedó en ninguna venta.</strong>
        <div class="small text-muted" style="margin-top: 2px;">
            El cliente pagó con QR pero el cobro se cerró antes de registrar la venta (corte de internet, ventana cerrada, etc.).
            ${esAdmin ? 'Registrá la venta a mano o devolvé el dinero, y marcalo como resuelto.' : 'Avisale al administrador.'}
        </div>
        <table><tbody>${filas}</tbody></table>`;
    banner.style.display = '';
}

window.mpDevolverCobroSinVenta = async function (orderId) {
    const o = mpCobrosSinVenta.find(x => x.order_id === orderId);
    if (!o) return;
    const currency = (state.settings && state.settings.currency) || '$';
    if (!confirm(`¿Devolverle ${currency}${(Number(o.amount) || 0).toFixed(2)} al cliente por Mercado Pago?`)) return;
    const r = await invocarMercadoPago('refund_order', { order_id: orderId });
    if (!r.ok || !r.refunded) { alert('No se pudo devolver: ' + (r.error || 'Mercado Pago no confirmó la devolución.')); return; }
    mpCobrosSinVenta = mpCobrosSinVenta.filter(x => x.order_id !== orderId);
    renderMpPendientes();
    alert('Dinero devuelto al cliente por Mercado Pago.');
};

window.mpMarcarRevisado = async function (orderId) {
    const nota = prompt('Cobro marcado como resuelto. Nota opcional (por ejemplo, la venta donde se registró):', '');
    if (nota === null) return;
    const r = await invocarMercadoPago('resolve_order', { order_id: orderId, note: nota });
    if (!r.ok) { alert('No se pudo marcar: ' + r.error); return; }
    mpCobrosSinVenta = mpCobrosSinVenta.filter(o => o.order_id !== orderId);
    renderMpPendientes();
};
