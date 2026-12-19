/* ==========================================================================
   DHMotopartes - Facturación Electrónica ARCA (AFIP) Integration
   ========================================================================== */

/**
 * Clase abstracta que define la interfaz del facturador electrónico.
 */
class FacturadorElectronico {
    /**
     * Comprueba si el servicio de facturación está disponible.
     * @returns {Promise<{online: boolean, message?: string, error?: string}>}
     */
    async obtenerEstado() {
        throw new Error("Método 'obtenerEstado' no implementado.");
    }

    /**
     * Solicita la emisión de un comprobante electrónico (CAE).
     * @param {Object} venta - Objeto de venta con items, total, etc.
     * @param {Object} configFiscal - CUIT, punto de venta, condición de IVA, etc.
     * @returns {Promise<{success: boolean, nroComprobante?: string, cae?: string, caeFchVto?: string, error?: string}>}
     */
    async emitirComprobante(venta, configFiscal) {
        throw new Error("Método 'emitirComprobante' no implementado.");
    }
}

/**
 * Decide el comprobante de una venta con las reglas de ARCA (js/19-reglas-fiscales.js).
 * El receptor sale de la venta (datos cargados en el cobro) o del cliente registrado.
 */
function resolverComprobanteDeVenta(venta, configFiscal) {
    let receptor = venta.receptor || null;
    if (!receptor) {
        const customer = venta.customerId && typeof state !== 'undefined'
            ? state.customers.find(c => c.id === venta.customerId)
            : null;
        receptor = window.ReglasFiscales.receptorDesdeCliente(customer);
    }
    const settings = (typeof state !== 'undefined' && state.settings) || {};
    return window.ReglasFiscales.determinarComprobante({
        emisorCond: configFiscal && configFiscal.iva_condition,
        receptor,
        total: venta.total,
        letra: venta.letraSolicitada || 'auto',
        umbralCF: settings.fiscalUmbralConsumidorFinal
    });
}

/**
 * Facturador de simulación (Mock) para pruebas locales, homologación y modo offline.
 */
class MockFacturador extends FacturadorElectronico {
    async obtenerEstado() {
        return { online: true, message: "Servicio de simulación ARCA disponible." };
    }

    async emitirComprobante(venta, configFiscal) {
        return new Promise((resolve) => {
            setTimeout(() => {
                if (!configFiscal || !configFiscal.cuit || !configFiscal.pos_number) {
                    resolve({
                        success: false,
                        error: "Configuración fiscal incompleta (Falta CUIT o Punto de Venta)."
                    });
                    return;
                }
                const comp = resolverComprobanteDeVenta(venta, configFiscal);
                if (!comp.ok) {
                    resolve({ success: false, error: comp.errores.join(' ') });
                    return;
                }

                // Generar un número de factura secuencial simulado
                const randomInvoiceNum = Math.floor(100000 + Math.random() * 900000);
                const posStr = String(configFiscal.pos_number).padStart(4, '0');
                const nroComStr = String(randomInvoiceNum).padStart(8, '0');
                
                // Generar un CAE de 14 dígitos simulado
                const cae = String(Math.floor(10000000000000 + Math.random() * 90000000000000));
                
                // Fecha de vencimiento a 10 días
                const vto = new Date();
                vto.setDate(vto.getDate() + 10);
                const vtoStr = vto.toISOString().split('T')[0];

                resolve({
                    success: true,
                    nroComprobante: `${posStr}-${nroComStr}`,
                    cae: cae,
                    caeFchVto: vtoStr,
                    entorno: configFiscal.environment || 'homologacion',
                    letra: comp.letra,
                    cbteTipo: comp.cbteTipo,
                    receptor: { condIva: comp.condIva, docTipo: comp.docTipo, docNro: comp.docNro, nombre: comp.nombre },
                    emisor: { cuit: configFiscal.cuit, iva_condition: configFiscal.iva_condition, pos_number: configFiscal.pos_number },
                    importes: window.ReglasFiscales.calcularImportes({
                        letra: comp.letra,
                        total: venta.total,
                        lineas: window.ReglasFiscales.lineasDeVenta(venta, typeof state !== 'undefined' ? state.products : [])
                    })
                });
            }, 1000);
        });
    }
}

/**
 * Cliente de API real que se conecta a Supabase Edge Functions u otro proxy servidor.
 */
class ARCAFacturadorAPI extends FacturadorElectronico {
    constructor(apiUrl) {
        super();
        this.apiUrl = apiUrl;
    }

    async obtenerEstado() {
        try {
            // Un chequeo básico para ver si la función responde (se puede enviar una llamada vacía o similar)
            const resp = await invocarArcaWsfe(payload);
            if (!resp.ok) return { success: false, error: resp.error };
            const data = resp.data;

            // Exito: retornar estructura esperada por app.js
            return {
                success: true,
                nroComprobante: `${String(data.pos_number).padStart(4, '0')}-${String(data.nro).padStart(8, '0')}`,
                cae: data.cae,
                caeFchVto: formatearFechaArca(data.cae_vto),
                entorno: configFiscal.environment || 'homologacion',
                letra: comp.letra,
                cbteTipo: cbteTipo,
                receptor: { condIva: comp.condIva, docTipo: comp.docTipo, docNro: comp.docNro, nombre: comp.nombre },
                importes: imp,
                emisor: { cuit: configFiscal.cuit, iva_condition: configFiscal.iva_condition, pos_number: data.pos_number || configFiscal.pos_number }
            };
        } catch (e) {
            console.error("Excepción en ARCAFacturadorAPI.emitirComprobante:", e);
            return { success: false, error: e.message };
        }
    }
}

/**
 * Llama a la función arca-wsfe y normaliza la respuesta.
 * Si ARCA rechaza (HTTP 422), lee el motivo del cuerpo de la respuesta.
 */
async function invocarArcaWsfe(payload) {
    console.log("Invocando arca-wsfe con payload:", payload);
    let { data, error } = await supabaseClient.functions.invoke('arca-wsfe', { body: payload });
    if (error && error.context && typeof error.context.json === 'function') {
        try { data = await error.context.json(); } catch (e) { /* sin cuerpo JSON */ }
    }
    if (!data || data.ok === false || (error && !data)) {
        const errMsg = data ? (data.error || data.errores || data.observaciones || "Rechazado por ARCA")
            : ((error && error.message) || "Respuesta vacía del servidor");
        console.warn("ARCA rechazó el comprobante:", data || error);
        return { ok: false, error: typeof errMsg === 'object' ? JSON.stringify(errMsg) : String(errMsg) };
    }
    return { ok: true, data };
}

function formatearFechaArca(aaaammdd) {
    return aaaammdd ? `${aaaammdd.slice(0, 4)}-${aaaammdd.slice(4, 6)}-${aaaammdd.slice(6, 8)}` : "";
}

/**
 * Nota de crédito que anula la factura de una venta: misma letra, mismo receptor
 * e importes, asociada a la factura original.
 */
function resolverNotaCreditoDeVenta(venta, configFiscal) {
    const RF = window.ReglasFiscales;
    if (!venta || venta.estado_fiscal !== 'emitido' || !venta.cae || !venta.nro_comprobante) {
        return { ok: false, errores: ['La venta no tiene una factura emitida.'] };
    }
    let letra = venta.letra_comprobante || ({ 1: 'A', 6: 'B', 11: 'C' })[Number(venta.cbte_tipo)];
    let receptor = venta.receptor_fiscal;
    let cbteFactura = venta.cbte_tipo;
    if (!letra || !receptor || !cbteFactura) {
        // Venta facturada antes de guardar estos datos: se reconstruyen con las reglas
        const comp = resolverComprobanteDeVenta(venta, configFiscal);
        letra = letra || comp.letra;
        receptor = receptor || { condIva: comp.condIva, docTipo: comp.docTipo, docNro: comp.docNro, nombre: comp.nombre };
        cbteFactura = cbteFactura || comp.cbteTipo;
    }
    const importes = venta.importes_fiscales || RF.calcularImportes({
        letra,
        total: venta.total,
        lineas: RF.lineasDeVenta(venta, typeof state !== 'undefined' ? state.products : [])
    });
    const partes = String(venta.nro_comprobante).split('-');
    const asociado = {
        tipo: Number(cbteFactura),
        pto_vta: Number(partes[0]),
        nro: Number(partes[partes.length - 1]),
        cuit: String((venta.emisor_fiscal && venta.emisor_fiscal.cuit) || (configFiscal && configFiscal.cuit) || '').replace(/D/g, ''),
        cbte_fch: RF.fechaLocal(venta.date).replace(/-/g, '')
    };
    return { ok: true, letra, cbteTipo: RF.COMPROBANTES[letra].notaCredito, receptor, importes, asociado };
}

MockFacturador.prototype.emitirNotaCredito = function (venta, configFiscal) {
    return new Promise((resolve) => {
        setTimeout(() => {
            const nc = resolverNotaCreditoDeVenta(venta, configFiscal);
            if (!nc.ok) return resolve({ success: false, error: nc.errores.join(' ') });
            const posStr = String((configFiscal && configFiscal.pos_number) || nc.asociado.pto_vta).padStart(4, '0');
            const vto = new Date();
            vto.setDate(vto.getDate() + 10);
            resolve({
                success: true,
                nroComprobante: `${posStr}-${String(Math.floor(100000 + Math.random() * 900000)).padStart(8, '0')}`,
                cae: String(Math.floor(10000000000000 + Math.random() * 90000000000000)),
                caeFchVto: vto.toISOString().split('T')[0],
                letra: nc.letra,
                cbteTipo: nc.cbteTipo,
                asociado: nc.asociado
            });
        }, 1000);
    });
};

ARCAFacturadorAPI.prototype.emitirNotaCredito = async function (venta, configFiscal) {
    try {
        const nc = resolverNotaCreditoDeVenta(venta, configFiscal);
        if (!nc.ok) return { success: false, error: nc.errores.join(' ') };
        const resp = await invocarArcaWsfe({
            cbte_tipo: nc.cbteTipo,
            concepto: 1,
            doc_tipo: Number(nc.receptor.docTipo) || 99,
            doc_nro: Number(nc.receptor.docNro) || 0,
            cond_iva_receptor: Number(nc.receptor.condIva) || 5,
            imp_total: nc.importes.imp_total,
            imp_neto: nc.importes.imp_neto,
            imp_iva: nc.importes.imp_iva,
            imp_trib: 0,
            imp_op_ex: nc.importes.imp_op_ex || 0,
            imp_tot_conc: 0,
            iva: nc.importes.iva || [],
            cbtes_asoc: [nc.asociado]
        });
        if (!resp.ok) return { success: false, error: resp.error };
        const data = resp.data;
        return {
            success: true,
            nroComprobante: `${String(data.pos_number).padStart(4, '0')}-${String(data.nro).padStart(8, '0')}`,
            cae: data.cae,
            caeFchVto: formatearFechaArca(data.cae_vto),
            letra: nc.letra,
            cbteTipo: nc.cbteTipo,
            asociado: nc.asociado
        };
    } catch (e) {
        console.error("Excepción en emitirNotaCredito:", e);
        return { success: false, error: e.message };
    }
};

// Variable global del facturador en el scope de window
window.facturador = null;

/**
 * Inicializa el facturador correspondiente según la configuración.
 */
function initFacturador() {
    // Si Supabase está inicializado, apuntamos a la Edge Function de Supabase, en caso contrario usamos el Mock
    if (typeof supabaseInitialized !== 'undefined' && supabaseInitialized && typeof supabaseClient !== 'undefined' && supabaseClient) {
        const supabaseUrl = supabaseClient.supabaseUrl;
        window.facturador = new ARCAFacturadorAPI(`${supabaseUrl}/functions/v1/arca-wsfe`);
    } else {
        window.facturador = new MockFacturador();
    }
    console.log("Facturador electrónico inicializado:", window.facturador.constructor.name);
}

/**
 * Carga la configuración fiscal de la tienda.
 * Soporta modo Supabase (en la nube) y modo local/offline (LocalStorage).
 */
async function loadFiscalConfig() {
    if (typeof supabaseInitialized !== 'undefined' && supabaseInitialized && typeof supabaseClient !== 'undefined' && supabaseClient && typeof myStoreId !== 'undefined' && myStoreId) {
        try {
            const { data, error } = await supabaseClient
                .from('store_fiscal_configs')
                .select('*')
                .eq('store_id', myStoreId)
                .maybeSingle();

            if (!error) {
                if (data) {
                    localStorage.setItem(`dhmotopartes_fiscal_${myStoreId}`, JSON.stringify(data));
                }
                return data || null;
            }
            console.warn("No se pudo obtener configuración fiscal de Supabase, usando caché local:", error);
        } catch (e) {
            console.warn("Excepción al cargar configuración fiscal, usando caché local:", e);
        }
    }
    
    // Fallback Offline / LocalStorage
    const storeKey = (typeof myStoreId !== 'undefined' && myStoreId) ? myStoreId : 'local';
    const localData = localStorage.getItem(`dhmotopartes_fiscal_${storeKey}`);
    return localData ? JSON.parse(localData) : null;
}

/**
 * Guarda la configuración fiscal de la tienda.
 * Soporta modo Supabase (en la nube) y modo local/offline (LocalStorage).
 */
async function saveFiscalConfig(cuit, posNumber, ivaCondition, environment, certText, keyText) {
    const cuitClean = cuit.trim();
    const posInt = parseInt(posNumber) || 1;
    const ivaClean = ivaCondition;
    const envClean = environment || 'homologacion';

    if (typeof supabaseInitialized !== 'undefined' && supabaseInitialized && typeof supabaseClient !== 'undefined' && supabaseClient && typeof myStoreId !== 'undefined' && myStoreId) {
        // Enviar a la Edge Function
        const { data, error } = await supabaseClient.functions.invoke('fiscal-config', {
            body: {
                cuit: cuitClean,
                pos_number: posInt,
                iva_condition: ivaClean,
                environment: envClean,
                certificate_pem: certText ? certText.trim() : "",
                private_key_pem: keyText ? keyText.trim() : ""
            }
        });

        if (error) {
            console.error("Error al invocar fiscal-config:", error);
            throw new Error(error.message || "Error al comunicarse con el servidor fiscal");
        }
        if (data && data.error) {
            throw new Error(data.error);
        }

        // Si se guardó con éxito en Supabase, guardamos en LocalStorage SOLO los campos de visualización/display
        const storeKey = myStoreId;
        const localDisplayData = {
            cuit: cuitClean,
            pos_number: posInt,
            iva_condition: ivaClean,
            environment: envClean,
            cert_expires_at: data.cert_expires_at || null
        };
        localStorage.setItem(`dhmotopartes_fiscal_${storeKey}`, JSON.stringify(localDisplayData));

        return true;
    }

    // Fallback Offline / LocalStorage sin credenciales sensibles
    const storeKey = (typeof myStoreId !== 'undefined' && myStoreId) ? myStoreId : 'local';
    const localDisplayData = {
        cuit: cuitClean,
        pos_number: posInt,
        iva_condition: ivaClean,
        environment: envClean,
        cert_expires_at: null
    };
    localStorage.setItem(`dhmotopartes_fiscal_${storeKey}`, JSON.stringify(localDisplayData));
    return true;
}
