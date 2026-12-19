/* ==========================================================================
   COBRO CON FACTURA: tipo de comprobante y datos del receptor
   --------------------------------------------------------------------------
   En el cobro, al tildar "Emitir Factura Electrónica":
     - Comprobante: Automático / Factura A / B / C (solo las que la tienda puede emitir)
     - Receptor: cliente del carrito, consumidor final sin identificar u otros
       datos (documento, condición de IVA, nombre) sin tener que registrarlo.
     - Aviso en vivo: "Se emitirá Factura B a Consumidor Final" o qué falta.
   Las reglas vienen de js/19-reglas-fiscales.js.
   ========================================================================== */
const cobroFiscal = { cfg: null, cfgLoaded: false };

function cobroFiscalEls() {
    return {
        emit: document.getElementById('checkout-emit-invoice'),
        panel: document.getElementById('checkout-invoice-panel'),
        letter: document.getElementById('checkout-invoice-letter'),
        mode: document.getElementById('checkout-receptor-mode'),
        other: document.getElementById('checkout-receptor-other'),
        docTipo: document.getElementById('checkout-receptor-doc-tipo'),
        docNro: document.getElementById('checkout-receptor-doc-nro'),
        condIva: document.getElementById('checkout-receptor-cond-iva'),
        nombre: document.getElementById('checkout-receptor-nombre'),
        preview: document.getElementById('checkout-invoice-preview')
    };
}

function cobroFiscalCustomer() {
    const sel = document.getElementById('cart-customer-select');
    const id = sel ? sel.value : '0';
    return id && id !== '0' ? state.customers.find(c => c.id === id) || null : null;
}

// Receptor según lo elegido en el cobro
function receptorDelCobro() {
    const RF = window.ReglasFiscales;
    const el = cobroFiscalEls();
    const mode = el.mode ? el.mode.value : 'auto';
    if (mode === 'otro') {
        return {
            condIva: parseInt(el.condIva && el.condIva.value, 10) || 5,
            docTipo: parseInt(el.docTipo && el.docTipo.value, 10) || 99,
            docNro: el.docNro ? el.docNro.value : '',
            nombre: el.nombre ? el.nombre.value.trim() : ''
        };
    }
    if (mode === 'cf') return { condIva: 5, docTipo: 99, docNro: '', nombre: '' };
    return RF.receptorDesdeCliente(cobroFiscalCustomer());
}

// Resultado de las reglas con lo que hay en pantalla
function evaluarCobroFiscal() {
    const RF = window.ReglasFiscales;
    const el = cobroFiscalEls();
    return RF.determinarComprobante({
        emisorCond: cobroFiscal.cfg && cobroFiscal.cfg.iva_condition,
        receptor: receptorDelCobro(),
        total: typeof checkoutTotalVal !== 'undefined' ? checkoutTotalVal : 0,
        letra: el.letter ? el.letter.value : 'auto',
        umbralCF: state.settings && state.settings.fiscalUmbralConsumidorFinal
    });
}

function actualizarCobroFiscal() {
    const RF = window.ReglasFiscales;
    const el = cobroFiscalEls();
    if (!el.panel || !el.emit) return;
    el.panel.style.display = el.emit.checked ? '' : 'none';
    if (el.other) el.other.style.display = el.mode && el.mode.value === 'otro' ? '' : 'none';
    if (!el.emit.checked || !el.preview) return;

    if (!cobroFiscal.cfgLoaded) {
        el.preview.className = 'checkout-invoice-preview';
        el.preview.textContent = 'Cargando datos fiscales de la tienda...';
        return;
    }
    if (!cobroFiscal.cfg || !cobroFiscal.cfg.cuit) {
        el.preview.className = 'checkout-invoice-preview is-error';
        el.preview.textContent = 'La tienda no tiene configurada la facturación electrónica (Configuración > Facturación).';
        return;
    }
    const r = evaluarCobroFiscal();
    if (r.ok) {
        const doc = r.docTipo === 99 ? '' : ` · ${RF.docTipoNombre(r.docTipo)} ${r.docNro}`;
        const quien = r.nombre || RF.condIvaNombre(r.condIva);
        el.preview.className = 'checkout-invoice-preview is-ok';
        el.preview.textContent = `Se emitirá Factura ${r.letra} a ${quien} (${RF.condIvaNombre(r.condIva)})${doc}`;
    } else {
        el.preview.className = 'checkout-invoice-preview is-error';
        el.preview.textContent = r.errores.join(' ');
    }
}

// Al abrir el cobro: opciones según la tienda y el cliente del carrito
async function prepararCobroFiscal() {
    const RF = window.ReglasFiscales;
    const el = cobroFiscalEls();
    if (!RF || !el.panel) return;

    if (el.docTipo && !el.docTipo.options.length) {
        el.docTipo.innerHTML = RF.DOC_TIPOS.map(d => `<option value="${d.id}">${d.nombre}</option>`).join('');
    }
    if (el.condIva && !el.condIva.options.length) {
        el.condIva.innerHTML = RF.COND_IVA.map(c => `<option value="${c.id}">${c.nombre}</option>`).join('');
    }
    const customer = cobroFiscalCustomer();
    if (el.mode) {
        const esc = (t) => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        const label = customer ? `Cliente: ${esc(customer.name)}` : 'Cliente del carrito (no hay)';
        el.mode.innerHTML = `
            <option value="auto"${customer ? '' : ' disabled'}>${label}</option>
            <option value="cf">Consumidor Final (sin identificar)</option>
            <option value="otro">Otros datos (cargar documento)</option>`;
        el.mode.value = customer ? 'auto' : 'cf';
    }
    if (el.docTipo) el.docTipo.value = '96';
    if (el.docNro) el.docNro.value = '';
    if (el.condIva) el.condIva.value = '5';
    if (el.nombre) el.nombre.value = '';

    cobroFiscal.cfgLoaded = false;
    actualizarCobroFiscal();
    try {
        cobroFiscal.cfg = typeof loadFiscalConfig === 'function' ? await loadFiscalConfig() : null;
    } catch (e) {
        cobroFiscal.cfg = null;
    }
    cobroFiscal.cfgLoaded = true;

    if (el.letter) {
        const letras = RF.letrasDelEmisor(cobroFiscal.cfg && cobroFiscal.cfg.iva_condition);
        el.letter.innerHTML = '<option value="auto">Automático (según el cliente)</option>' +
            letras.map(l => `<option value="${l}">Factura ${l}</option>`).join('');
        el.letter.value = 'auto';
    }
    actualizarCobroFiscal();
}

/**
 * Antes de registrar la venta: si se pide factura, valida y devuelve los datos
 * para guardar en la venta. { ok, receptor, letra } o { ok:false } (ya avisó).
 */
function validarCobroFiscalAntesDeCobrar() {
    const el = cobroFiscalEls();
    if (!el.emit || !el.emit.checked) return { ok: true, receptor: null, letra: null };
    const receptor = receptorDelCobro();
    const letra = el.letter ? el.letter.value : 'auto';
    // Sin configuración fiscal se deja seguir: la venta queda "pendiente" de facturar, como antes
    if (!cobroFiscal.cfg || !cobroFiscal.cfg.cuit) return { ok: true, receptor, letra };
    const r = evaluarCobroFiscal();
    if (!r.ok) {
        alert('No se puede emitir la factura:\n\n' + r.errores.join('\n') + '\n\nCorregí los datos del comprobante o destildá "Emitir Factura Electrónica".');
        actualizarCobroFiscal();
        return { ok: false };
    }
    return { ok: true, receptor, letra };
}

document.addEventListener('DOMContentLoaded', () => {
    // Alícuotas de IVA en el formulario de producto
    const ivaProd = document.getElementById('prod-iva-alicuota');
    if (ivaProd && window.ReglasFiscales) {
        ivaProd.innerHTML = window.ReglasFiscales.ALICUOTAS.map(a => `<option value="${a.id}">${a.nombre}</option>`).join('');
        ivaProd.value = '5';
    }
    const el = cobroFiscalEls();
    ['emit', 'letter', 'mode', 'docTipo', 'condIva'].forEach(k => {
        if (el[k]) el[k].addEventListener('change', actualizarCobroFiscal);
    });
    ['docNro', 'nombre'].forEach(k => {
        if (el[k]) el[k].addEventListener('input', actualizarCobroFiscal);
    });
});
