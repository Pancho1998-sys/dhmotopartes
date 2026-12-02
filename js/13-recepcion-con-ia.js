/* ==========================================================================
   AI Receipt Scanner & Staging Menu
   ========================================================================== */
let tempReceptionFile = null;
let tempReceptionFileBase64 = null;
let tempReceptionMimeType = null;
let tempStagingItems = [];

window.togglePasswordVisibility = function(inputId) {
    const el = document.getElementById(inputId);
    if (!el) return;
    el.type = el.type === 'password' ? 'text' : 'password';
};

function openReceptionAiModal() {
    tempReceptionFile = null;
    tempReceptionFileBase64 = null;
    tempReceptionMimeType = null;
    tempStagingItems = [];

    // Reset Steps visibility
    const stepUpload = document.getElementById('reception-step-upload');
    const stepStaging = document.getElementById('reception-step-staging');
    const btnBack = document.getElementById('btn-reception-back');
    const btnProcess = document.getElementById('btn-reception-process-ai');
    const btnAuthorize = document.getElementById('btn-reception-authorize');
    const loadingContainer = document.getElementById('reception-loading-container');
    const dropzone = document.getElementById('reception-dropzone');
    const previewCard = document.getElementById('reception-file-preview-card');

    if (stepUpload) stepUpload.style.display = 'block';
    if (stepStaging) stepStaging.style.display = 'none';
    if (btnBack) btnBack.style.display = 'none';
    if (btnProcess) btnProcess.style.display = 'inline-flex';
    if (btnAuthorize) btnAuthorize.style.display = 'none';
    if (loadingContainer) loadingContainer.style.display = 'none';
    if (dropzone) dropzone.style.display = 'block';
    if (previewCard) previewCard.style.display = 'none';

    // Populate quick API key if available
    const keyInput = document.getElementById('reception-quick-api-key');
    const keyStatusText = document.getElementById('reception-ai-key-status-text');
    const currentKey = isCloudStoreSession() ? '' : ((state.settings && state.settings.geminiApiKey) || '');
    if (keyInput) keyInput.value = currentKey;
    if (isCloudStoreSession()) refreshGeminiKeyStatus();
    if (keyStatusText) {
        if (currentKey) {
            keyStatusText.innerHTML = '<span style="color: var(--success); font-weight: 600;">✓ Clave Gemini configurada y activa</span>';
        } else {
            keyStatusText.innerHTML = '<span style="color: var(--warning); font-weight: 600;">⚠ Sin clave API configurada (o usa el botón "Probar con Remito Demo")</span>';
        }
    }

    openModal('modal-reception-ai');
    if (window.lucide) lucide.createIcons();
}

// Realistic sample receipt from a motorcycle parts distributor for quick demo & testing
const DEMO_RECEIPT_DATA = {
    proveedor: "Distribuidora Motos del Plata S.A.",
    numero_comprobante: "REM-00049281",
    items: [
        { codigo: "REP-BUJ-C7HSA", descripcion: "Bujía NGK C7HSA (Motos 110cc)", cantidad: 20, costo_unitario: 650.00 },
        { codigo: "REP-CAD-428H", descripcion: "Cadena de Transmisión 428H-118L Reforzada WStandard", cantidad: 8, costo_unitario: 4800.00 },
        { codigo: "REP-PAS-YBR", descripcion: "Juego de Pastillas de Freno Delantero Yamaha YBR 125", cantidad: 12, costo_unitario: 2400.00 },
        { codigo: "REP-CAB-TITAN", descripcion: "Cable de Embrague Honda CG Titan 150", cantidad: 15, costo_unitario: 1100.00 },
        { codigo: "LUB-MOT-20W50", descripcion: "Aceite Motul 3000 4T 20W50 Mineral 1L", cantidad: 24, costo_unitario: 3900.00 },
        { codigo: "REP-JUN-WAVE", descripcion: "Juego de Juntas Completo Honda Wave 110 S", cantidad: 6, costo_unitario: 2150.00 },
        { codigo: "REP-FIL-XR150", descripcion: "Filtro de Aire Honda XR 150 L", cantidad: 10, costo_unitario: 1750.00 },
        { codigo: "REP-REL-12V", descripcion: "Relay de Arranque Universal 12V 4 Pines", cantidad: 10, costo_unitario: 1350.00 }
    ]
};

function initReceptionAiListeners() {
    const dropzone = document.getElementById('reception-dropzone');
    const fileInput = document.getElementById('reception-file-input');
    const cameraInput = document.getElementById('reception-camera-input');
    const btnClear = document.getElementById('btn-reception-clear-file');
    const btnDemo = document.getElementById('btn-load-demo-receipt');
    const btnProcess = document.getElementById('btn-reception-process-ai');
    const btnSaveKey = document.getElementById('btn-save-quick-api-key');
    const btnBack = document.getElementById('btn-reception-back');
    const btnAddRow = document.getElementById('btn-staging-add-row');
    const btnApplyMargin = document.getElementById('btn-apply-global-margin');
    const btnAuthorize = document.getElementById('btn-reception-authorize');

    if (dropzone) {
        dropzone.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropzone.classList.add('dragover');
        });
        dropzone.addEventListener('dragleave', (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropzone.classList.remove('dragover');
        });
        dropzone.addEventListener('drop', (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropzone.classList.remove('dragover');
            if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                handleReceptionFileSelected(e.dataTransfer.files[0]);
            }
        });
    }

    if (fileInput) {
        fileInput.addEventListener('change', (e) => {
            if (e.target.files && e.target.files[0]) {
                handleReceptionFileSelected(e.target.files[0]);
            }
        });
    }

    if (cameraInput) {
        cameraInput.addEventListener('change', (e) => {
            if (e.target.files && e.target.files[0]) {
                handleReceptionFileSelected(e.target.files[0]);
            }
        });
    }

    if (btnClear) {
        btnClear.addEventListener('click', () => {
            tempReceptionFile = null;
            tempReceptionFileBase64 = null;
            tempReceptionMimeType = null;
            const drop = document.getElementById('reception-dropzone');
            const card = document.getElementById('reception-file-preview-card');
            const fi = document.getElementById('reception-file-input');
            const ci = document.getElementById('reception-camera-input');
            if (drop) drop.style.display = 'block';
            if (card) card.style.display = 'none';
            if (fi) fi.value = '';
            if (ci) ci.value = '';
        });
    }

    if (btnSaveKey) {
        btnSaveKey.addEventListener('click', () => {
            const val = (document.getElementById('reception-quick-api-key').value || '').trim();
            if (isCloudStoreSession()) {
                saveGeminiKeyToServer(val).then(ok => {
                    if (ok) document.getElementById('reception-quick-api-key').value = '';
                });
                return;
            }
            if (!state.settings) state.settings = {};
            state.settings.geminiApiKey = val;
            const setGen = document.getElementById('set-gemini-api-key');
            if (setGen) setGen.value = val;
            saveDatabase();
            const keyStatusText = document.getElementById('reception-ai-key-status-text');
            if (keyStatusText) {
                if (val) {
                    keyStatusText.innerHTML = '<span style="color: var(--success); font-weight: 600;">✓ Clave Gemini guardada con éxito</span>';
                } else {
                    keyStatusText.innerHTML = '<span style="color: var(--warning); font-weight: 600;">⚠ Clave eliminada</span>';
                }
            }
            playScanSound('success');
        });
    }

    if (btnDemo) {
        btnDemo.addEventListener('click', async () => {
            const loading = document.getElementById('reception-loading-container');
            const drop = document.getElementById('reception-dropzone');
            const card = document.getElementById('reception-file-preview-card');
            if (loading) loading.style.display = 'block';
            if (drop) drop.style.display = 'none';
            if (card) card.style.display = 'none';

            await new Promise(r => setTimeout(r, 650));
            if (loading) loading.style.display = 'none';
            processExtractedReceiptData(DEMO_RECEIPT_DATA);
            playScanSound('success');
        });
    }

    if (btnProcess) {
        btnProcess.addEventListener('click', async () => {
            if (!tempReceptionFileBase64) {
                alert("Por favor selecciona primero una imagen o documento PDF de tu remito o factura.");
                return;
            }

            let apiKey = (state.settings && state.settings.geminiApiKey) || (document.getElementById('reception-quick-api-key') ? document.getElementById('reception-quick-api-key').value.trim() : '');
            if (isCloudStoreSession()) {
                // La clave la pone el servidor; si escribieron una nueva en el campo rápido, guardarla primero
                if (apiKey) {
                    await saveGeminiKeyToServer(apiKey);
                    const qkCloud = document.getElementById('reception-quick-api-key');
                    if (qkCloud) qkCloud.value = '';
                }
                apiKey = '__server__';
            }
            if (!apiKey) {
                const wantsDemo = confirm("No tienes configurada una clave de Gemini API.\n\n¿Deseas probar con el 'Remito de Demostración' para ver el funcionamiento de la Carga Prevista?");
                if (wantsDemo) {
                    processExtractedReceiptData(DEMO_RECEIPT_DATA);
                    playScanSound('success');
                    return;
                }
                const promptKey = prompt("Ingresa tu API Key de Google Gemini (puedes obtenerla gratis en aistudio.google.com):");
                if (promptKey && promptKey.trim()) {
                    apiKey = promptKey.trim();
                } else {
                    return;
                }
            }

            // Guardar y persistir la clave activa (solo en Modo Local; en la nube vive en el servidor)
            if (!isCloudStoreSession()) {
                if (!state.settings) state.settings = {};
                state.settings.geminiApiKey = apiKey;
                const setGen = document.getElementById('set-gemini-api-key');
                if (setGen) setGen.value = apiKey;
                const qk = document.getElementById('reception-quick-api-key');
                if (qk) qk.value = apiKey;
                saveDatabase();
            }

            const loading = document.getElementById('reception-loading-container');
            const card = document.getElementById('reception-file-preview-card');
            const drop = document.getElementById('reception-dropzone');
            if (loading) loading.style.display = 'block';
            if (card) card.style.display = 'none';
            if (drop) drop.style.display = 'none';

            try {
                const extracted = await callGeminiReceiptExtractor(tempReceptionFileBase64, tempReceptionMimeType, apiKey);
                if (loading) loading.style.display = 'none';
                if (!extracted || !extracted.items || extracted.items.length === 0) {
                    throw new Error("No se detectaron líneas de productos legibles en el comprobante. Verifica que la imagen sea nítida.");
                }
                processExtractedReceiptData(extracted);
                playScanSound('success');
            } catch (err) {
                console.error("Gemini Extraction Error:", err);
                if (loading) loading.style.display = 'none';
                if (card) card.style.display = 'flex';
                alert("Error al procesar el remito con IA: " + err.message);
            }
        });
    }

    if (btnBack) {
        btnBack.addEventListener('click', () => {
            const stepUpload = document.getElementById('reception-step-upload');
            const stepStaging = document.getElementById('reception-step-staging');
            const btnBackEl = document.getElementById('btn-reception-back');
            const btnProcessEl = document.getElementById('btn-reception-process-ai');
            const btnAuthorizeEl = document.getElementById('btn-reception-authorize');
            const drop = document.getElementById('reception-dropzone');
            const card = document.getElementById('reception-file-preview-card');

            if (stepUpload) stepUpload.style.display = 'block';
            if (stepStaging) stepStaging.style.display = 'none';
            if (btnBackEl) btnBackEl.style.display = 'none';
            if (btnProcessEl) btnProcessEl.style.display = 'inline-flex';
            if (btnAuthorizeEl) btnAuthorizeEl.style.display = 'none';

            if (tempReceptionFileBase64) {
                if (card) card.style.display = 'flex';
                if (drop) drop.style.display = 'none';
            } else {
                if (drop) drop.style.display = 'block';
                if (card) card.style.display = 'none';
            }
            if (window.lucide) lucide.createIcons();
        });
    }

    if (btnAddRow) {
        btnAddRow.addEventListener('click', () => {
            if (typeof addManualStagingRow === 'function') addManualStagingRow();
        });
    }

    if (btnApplyMargin) {
        btnApplyMargin.addEventListener('click', () => {
            if (typeof applyGlobalMarginToStaging === 'function') applyGlobalMarginToStaging();
        });
    }

    if (btnAuthorize) {
        btnAuthorize.addEventListener('click', () => {
            if (typeof authorizeStockReception === 'function') authorizeStockReception();
        });
    }
}

function handleReceptionFileSelected(file) {
    if (!file) return;
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg', 'application/pdf'];
    if (!allowed.some(t => file.type.toLowerCase().includes(t.replace('image/', '')) || file.type.toLowerCase() === t)) {
        alert("Formato de archivo no compatible. Por favor sube una imagen (JPG, PNG, WEBP) o un documento PDF.");
        return;
    }

    tempReceptionFile = file;
    tempReceptionMimeType = file.type || 'image/jpeg';

    const reader = new FileReader();
    reader.onload = function(e) {
        tempReceptionFileBase64 = e.target.result;

        const drop = document.getElementById('reception-dropzone');
        const card = document.getElementById('reception-file-preview-card');
        const fname = document.getElementById('reception-preview-filename');
        const fsize = document.getElementById('reception-preview-filesize');
        const pimg = document.getElementById('reception-preview-img');
        const picon = document.getElementById('reception-preview-default-icon');

        if (drop) drop.style.display = 'none';
        if (card) card.style.display = 'flex';
        if (fname) fname.textContent = file.name;
        if (fsize) fsize.textContent = `${(file.size / 1024).toFixed(1)} KB`;

        if (file.type.startsWith('image/')) {
            if (pimg) {
                pimg.src = tempReceptionFileBase64;
                pimg.style.display = 'block';
            }
            if (picon) picon.style.display = 'none';
        } else {
            if (pimg) pimg.style.display = 'none';
            if (picon) picon.style.display = 'block';
        }
    };
    reader.readAsDataURL(file);
}

/* ==========================================================================
   CLAVE DE GEMINI EN EL SERVIDOR (modo nube)
   La clave se guarda en public.store_secrets mediante set_store_gemini_key y
   solo la usa la Edge Function "gemini-extract". En Modo Local sigue en esta PC.
   ========================================================================== */
function isCloudStoreSession() {
    return !isLocalOfflineMode && !!supabaseInitialized && !!supabaseClient && !!myStoreId;
}

async function refreshGeminiKeyStatus() {
    if (!isCloudStoreSession()) return null;
    let hasKey = null;
    try {
        const { data, error } = await supabaseClient.rpc('store_has_gemini_key');
        if (!error) hasKey = !!data;
    } catch (e) { /* sin conexión o SQL 07 sin ejecutar */ }

    const settingsInput = document.getElementById('set-gemini-api-key');
    if (settingsInput) {
        settingsInput.placeholder = hasKey
            ? '✓ Clave guardada en el servidor (escribí una nueva para reemplazarla)'
            : 'AIzaSy... (se guarda solo en el servidor)';
    }
    const quickInput = document.getElementById('reception-quick-api-key');
    if (quickInput) quickInput.placeholder = hasKey ? '✓ Guardada en el servidor' : 'API Key de Gemini...';
    const statusText = document.getElementById('reception-ai-key-status-text');
    if (statusText && hasKey !== null) {
        statusText.innerHTML = hasKey
            ? '<span style="color: var(--success); font-weight: 600;">✓ Clave Gemini configurada (guardada en el servidor)</span>'
            : '<span style="color: var(--warning); font-weight: 600;">⚠ Sin clave API configurada (o usa el botón "Probar con Remito Demo")</span>';
    }
    return hasKey;
}

async function saveGeminiKeyToServer(newKey) {
    try {
        const { error } = await supabaseClient.rpc('set_store_gemini_key', { new_key: newKey || '' });
        if (error) throw error;
        await refreshGeminiKeyStatus();
        playScanSound('success');
        return true;
    } catch (err) {
        console.error('No se pudo guardar la clave de Gemini en el servidor:', err);
        alert('No se pudo guardar la clave de Gemini en el servidor: ' + (err.message || err) +
            '\n\nSolo el administrador de la tienda puede cambiarla. Si el error persiste, verificá que se haya ejecutado supabase/sql/07_seguridad_y_funciones.sql.');
        return false;
    }
}

async function callGeminiReceiptExtractor(dataUrl, mimeType, apiKey) {
    const rawBase64 = dataUrl.split(',')[1] || dataUrl;
    const cleanMime = mimeType || 'image/jpeg';

    const promptText = `Eres un asistente experto en digitalización de remitos, facturas y comprobantes de compra de repuestos para motocicletas, accesorios y herramientas de talleres.
Analiza la imagen o PDF adjunto y extrae todos los productos o repuestos incluidos en la lista o tabla del comprobante.

Devuelve estrictamente un JSON con este formato exacto:
{
  "proveedor": "Nombre de la distribuidora o proveedor si figura en el encabezado (ej: WStandard, Distribuidora Motos, etc., o null)",
  "numero_comprobante": "Número de remito o factura (ej: 0001-00049281, o null)",
  "items": [
    {
      "codigo": "Código o SKU del artículo según figura en el remito",
      "descripcion": "Nombre o descripción clara del repuesto",
      "cantidad": 10,
      "costo_unitario": 1250.00
    }
  ]
}

Reglas obligatorias:
1. 'cantidad' debe ser un número positivo (no string).
2. 'costo_unitario' debe ser el precio unitario de costo o compra según figure en el comprobante (número flotante, no string). Si no tiene costo o sólo es remito de traslado sin precio, usa 0.
3. Si un artículo no tiene código explícito, genera un código alfanumérico corto y limpio representativo basado en el tipo de repuesto (ej: REP-BUJIA-110).
4. No incluyas subtotales ni impuestos como filas de productos.
5. Devuelve solo el JSON válido sin texto previo ni posterior.`;

    const body = {
        contents: [
            {
                parts: [
                    {
                        inlineData: {
                            mimeType: cleanMime,
                            data: rawBase64
                        }
                    },
                    {
                        text: promptText
                    }
                ]
            }
        ],
        generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json"
        }
    };

    const models = [
        'gemini-3.5-flash-lite',
        'gemini-3.1-flash-lite',
        'gemini-3.5-flash',
        'gemini-flash-lite-latest',
        'gemini-3.8-flash'
    ];
    let lastError = null;

    if (isCloudStoreSession()) {
        // La clave nunca llega al navegador: la Edge Function la lee del servidor
        const { data, error } = await supabaseClient.functions.invoke('gemini-extract', {
            body: { models, request: body }
        });
        if (error) {
            let detail = error.message || String(error);
            try {
                const ctx = error.context && typeof error.context.json === 'function' ? await error.context.json() : null;
                if (ctx && ctx.error === 'SIN_CLAVE') detail = 'SIN_CLAVE';
                else if (ctx && (ctx.message || ctx.error)) detail = ctx.message || ctx.error;
            } catch (e) { /* respuesta sin JSON */ }
            if (detail === 'SIN_CLAVE') {
                throw new Error('La tienda no tiene cargada la clave de Gemini. Cargala en Configuración → Inteligencia Artificial (se guarda solo en el servidor).');
            }
            throw new Error('Carga con IA: ' + detail);
        }
        if (!data || !data.text) throw new Error('Respuesta vacía del servicio de IA.');
        return JSON.parse(String(data.text).trim());
    }

    for (const model of models) {
        try {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
            const response = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
                body: JSON.stringify(body)
            });

            if (!response.ok) {
                const errData = await response.json().catch(() => ({}));
                const msg = (errData.error && errData.error.message) || `HTTP ${response.status}`;
                lastError = new Error(`[${model}] ${msg}`);
                continue;
            }

            const result = await response.json();
            const textResponse = result.candidates?.[0]?.content?.parts?.[0]?.text;
            if (!textResponse) throw new Error(`Respuesta vacía del modelo Gemini (${model})`);

            const parsed = JSON.parse(textResponse.trim());
            return parsed;
        } catch (e) {
            lastError = e;
        }
    }

    throw lastError || new Error("No se pudo conectar con el servicio Gemini Vision.");
}

function guessCategoryFromText(text) {
    if (!text) return 'Repuestos de Motor';
    const t = text.toLowerCase();
    if (t.includes('aceite') || t.includes('lubricante') || t.includes('grasa') || t.includes('motul') || t.includes('castrol') || t.includes('valvoline')) {
        return 'Aceites';
    }
    if (t.includes('freno') || t.includes('pastilla') || t.includes('disco') || t.includes('zapata') || t.includes('caliper') || t.includes('bomba freno')) {
        return 'Frenos';
    }
    if (t.includes('cadena') || t.includes('corona') || t.includes('piñon') || t.includes('pinon') || t.includes('transmision') || t.includes('correa')) {
        return 'Transmisión';
    }
    if (t.includes('bujia') || t.includes('relay') || t.includes('bateria') || t.includes('bobina') || t.includes('cdi') || t.includes('estator') || t.includes('regulador') || t.includes('lampara') || t.includes('faro') || t.includes('giro')) {
        return 'Sistema Eléctrico';
    }
    if (t.includes('herramienta') || t.includes('llave') || t.includes('extractor') || t.includes('tubo') || t.includes('pinza')) {
        return 'Herramientas';
    }
    if (t.includes('casco') || t.includes('guante') || t.includes('candado') || t.includes('funda') || t.includes('parabrisa') || t.includes('espejo')) {
        return 'Accesorios';
    }
    return 'Repuestos de Motor';
}

function processExtractedReceiptData(receiptData) {
    if (!receiptData || !receiptData.items || receiptData.items.length === 0) {
        alert("El comprobante procesado no contiene artículos válidos.");
        return;
    }

    const supplierSelect = document.getElementById('staging-supplier-select');
    if (supplierSelect) {
        let optionsHtml = '<option value="">Proveedor general / No especificado</option>';
        (state.suppliers || []).forEach(s => {
            optionsHtml += `<option value="${s.id}">${s.name} ${s.phone ? `(${s.phone})` : ''}</option>`;
        });
        supplierSelect.innerHTML = optionsHtml;

        if (receiptData.proveedor) {
            const normP = receiptData.proveedor.toLowerCase();
            const matchedSupp = (state.suppliers || []).find(s => 
                s.name.toLowerCase().includes(normP) || normP.includes(s.name.toLowerCase())
            );
            if (matchedSupp) {
                supplierSelect.value = matchedSupp.id;
            }
        }
    }

    const invInput = document.getElementById('staging-invoice-num');
    if (invInput) {
        invInput.value = receiptData.numero_comprobante || '';
    }

    const defaultMargin = parseFloat(document.getElementById('staging-global-margin')?.value) || 40;

    const usedStagingSkus = new Set();
    tempStagingItems = receiptData.items.map((item, index) => {
        const rawItemCode = (item.codigo || '').toString().trim().toUpperCase();
        const itemCode = rawItemCode || generateUniqueProductSku(usedStagingSkus);
        usedStagingSkus.add(itemCode);
        const itemName = (item.descripcion || 'Repuesto sin descripción').trim();
        const itemQty = Math.max(1, parseFloat(item.cantidad) || 1);
        const itemCost = Math.max(0, parseFloat(item.costo_unitario) || 0);

        let existingProd = state.products.find(p => p.sku && p.sku.toUpperCase() === itemCode);
        
        if (!existingProd && itemName.length >= 6) {
            const normName = itemName.toLowerCase();
            existingProd = state.products.find(p => {
                const pNorm = (p.name || '').toLowerCase();
                return pNorm.includes(normName) || normName.includes(pNorm);
            });
        }

        const isNew = !existingProd;
        const category = existingProd ? existingProd.category : guessCategoryFromText(itemName);

        let price = 0;
        let priceWholesale = 0;

        if (existingProd) {
            if (itemCost > 0 && Math.abs(itemCost - (existingProd.cost || 0)) > 1) {
                price = Math.round(itemCost * (1 + (defaultMargin / 100)));
                priceWholesale = Math.round(itemCost * (1 + ((defaultMargin * 0.5) / 100)));
            } else {
                price = existingProd.price || Math.round(itemCost * (1 + (defaultMargin / 100)));
                priceWholesale = existingProd.priceWholesale || Math.round(price * 0.85);
            }
        } else {
            price = itemCost > 0 ? Math.round(itemCost * (1 + (defaultMargin / 100))) : 0;
            priceWholesale = itemCost > 0 ? Math.round(itemCost * (1 + ((defaultMargin * 0.5) / 100))) : 0;
        }

        return {
            id: isNew ? null : existingProd.id,
            isNew,
            sku: existingProd ? existingProd.sku : itemCode,
            name: existingProd ? existingProd.name : itemName,
            category,
            quantity: itemQty,
            cost: itemCost,
            price,
            priceWholesale,
            existingStock: existingProd ? (existingProd.stock || 0) : 0,
            targetLocation: 'local'
        };
    });

    const stepUpload = document.getElementById('reception-step-upload');
    const stepStaging = document.getElementById('reception-step-staging');
    const btnBack = document.getElementById('btn-reception-back');
    const btnProcess = document.getElementById('btn-reception-process-ai');
    const btnAuthorize = document.getElementById('btn-reception-authorize');

    if (stepUpload) stepUpload.style.display = 'none';
    if (stepStaging) stepStaging.style.display = 'block';
    if (btnBack) btnBack.style.display = 'inline-flex';
    if (btnProcess) btnProcess.style.display = 'none';
    if (btnAuthorize) btnAuthorize.style.display = 'inline-flex';

    renderStagingTable();
    if (window.lucide) lucide.createIcons();
}

function renderStagingTable() {
    const tbody = document.getElementById('staging-table-body');
    if (!tbody) return;

    if (tempStagingItems.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="9" class="text-center text-muted" style="padding: 30px;">
                    No hay productos en la lista previa. Pulsa "+ Añadir Repuesto Manual" o vuelve al paso de escaneo.
                </td>
            </tr>
        `;
        updateStagingMetrics();
        return;
    }

    const categories = (state.settings && state.settings.categories) || ['Sistema Eléctrico', 'Repuestos de Motor', 'Frenos', 'Transmisión', 'Herramientas', 'Accesorios', 'Aceites'];

    let rowsHtml = '';
    tempStagingItems.forEach((item, index) => {
        let catOptions = '';
        categories.forEach(cat => {
            catOptions += `<option value="${cat}" ${cat === item.category ? 'selected' : ''}>${cat}</option>`;
        });

        const statusBadge = item.isNew
            ? `<span class="staging-badge-new" title="Producto nuevo. Se creará en el catálogo al autorizar."><i data-lucide="plus-circle" style="width: 12px; height: 12px;"></i> Nuevo</span>`
            : `<span class="staging-badge-existing" title="Producto ya existente. Se sumará al stock actual (${item.existingStock})."><i data-lucide="check-circle-2" style="width: 12px; height: 12px;"></i> Stock: ${item.existingStock}</span>`;

        rowsHtml += `
            <tr data-index="${index}">
                <td>${statusBadge}</td>
                <td>
                    <input type="text" class="staging-input" value="${item.sku || ''}" onchange="updateStagingItem(${index}, 'sku', this.value)" style="text-transform: uppercase; font-family: monospace; font-weight: 700;">
                </td>
                <td>
                    <input type="text" class="staging-input" value="${item.name || ''}" onchange="updateStagingItem(${index}, 'name', this.value)" placeholder="Descripción...">
                </td>
                <td>
                    <select class="staging-input" onchange="updateStagingItem(${index}, 'category', this.value)">
                        ${catOptions}
                    </select>
                </td>
                <td class="text-center">
                    <input type="number" class="staging-input staging-input-number" min="0.1" step="any" value="${item.quantity}" onchange="updateStagingItem(${index}, 'quantity', this.value)" style="width: 70px;">
                </td>
                <td class="text-right">
                    <input type="number" class="staging-input staging-input-number" min="0" step="any" value="${item.cost}" onchange="updateStagingItem(${index}, 'cost', this.value)" style="width: 95px;">
                </td>
                <td class="text-right">
                    <input type="number" class="staging-input staging-input-number" min="0" step="any" value="${item.price}" onchange="updateStagingItem(${index}, 'price', this.value)" style="width: 95px; color: var(--primary); font-weight: 700;">
                </td>
                <td class="text-right">
                    <input type="number" class="staging-input staging-input-number" min="0" step="any" value="${item.priceWholesale}" onchange="updateStagingItem(${index}, 'priceWholesale', this.value)" style="width: 95px;">
                </td>
                <td class="text-center">
                    <button type="button" class="btn-remove-staging" onclick="removeStagingRow(${index})" title="Eliminar fila">
                        <i data-lucide="trash-2" style="width: 15px; height: 15px;"></i>
                    </button>
                </td>
            </tr>
        `;
    });

    tbody.innerHTML = rowsHtml;
    updateStagingMetrics();
    if (window.lucide) lucide.createIcons();
}

function updateStagingMetrics() {
    const totalCount = tempStagingItems.length;
    const newCount = tempStagingItems.filter(i => i.isNew).length;
    const existingCount = tempStagingItems.filter(i => !i.isNew).length;
    const totalCost = tempStagingItems.reduce((acc, i) => acc + (i.quantity * i.cost), 0);
    const currency = (state.settings && state.settings.currency) || '$';

    const elTotal = document.getElementById('staging-metric-total');
    const elNew = document.getElementById('staging-metric-new');
    const elExisting = document.getElementById('staging-metric-existing');
    const elCost = document.getElementById('staging-metric-cost');

    if (elTotal) elTotal.textContent = totalCount;
    if (elNew) elNew.textContent = newCount;
    if (elExisting) elExisting.textContent = existingCount;
    if (elCost) elCost.textContent = `${currency}${totalCost.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

window.updateStagingItem = function(index, field, value) {
    if (!tempStagingItems[index]) return;
    const item = tempStagingItems[index];

    if (field === 'quantity') {
        item.quantity = Math.max(0.1, parseFloat(value) || 1);
        updateStagingMetrics();
    } else if (field === 'cost') {
        item.cost = Math.max(0, parseFloat(value) || 0);
        const defaultMargin = parseFloat(document.getElementById('staging-global-margin')?.value) || 40;
        item.price = Math.round(item.cost * (1 + (defaultMargin / 100)));
        item.priceWholesale = Math.round(item.cost * (1 + ((defaultMargin * 0.5) / 100)));
        renderStagingTable();
    } else if (field === 'price') {
        item.price = Math.max(0, parseFloat(value) || 0);
    } else if (field === 'priceWholesale') {
        item.priceWholesale = Math.max(0, parseFloat(value) || 0);
    } else if (field === 'sku') {
        item.sku = (value || '').trim().toUpperCase();
        const matched = state.products.find(p => p.sku && p.sku.toUpperCase() === item.sku);
        if (matched) {
            item.isNew = false;
            item.id = matched.id;
            item.existingStock = matched.stock || 0;
            item.category = matched.category;
        } else {
            item.isNew = true;
            item.id = null;
            item.existingStock = 0;
        }
        renderStagingTable();
    } else if (field === 'name') {
        item.name = (value || '').trim();
    } else if (field === 'category') {
        item.category = value;
    }
};

window.removeStagingRow = function(index) {
    tempStagingItems.splice(index, 1);
    renderStagingTable();
};

window.addManualStagingRow = function() {
    const defaultMargin = parseFloat(document.getElementById('staging-global-margin')?.value) || 40;
    const categories = (state.settings && state.settings.categories) || ['Repuestos de Motor'];
    const usedStagingSkus = new Set(tempStagingItems.map(i => i.sku));
    tempStagingItems.push({
        id: null,
        isNew: true,
        sku: generateUniqueProductSku(usedStagingSkus),
        name: 'Nuevo Repuesto',
        category: categories[0] || 'Repuestos de Motor',
        quantity: 1,
        cost: 0,
        price: 0,
        priceWholesale: 0,
        existingStock: 0,
        targetLocation: 'local'
    });
    renderStagingTable();
};

window.applyGlobalMarginToStaging = function() {
    const margin = parseFloat(document.getElementById('staging-global-margin')?.value) || 40;
    tempStagingItems.forEach(item => {
        if (item.cost > 0) {
            item.price = Math.round(item.cost * (1 + (margin / 100)));
            item.priceWholesale = Math.round(item.cost * (1 + ((margin * 0.5) / 100)));
        }
    });
    renderStagingTable();
    playScanSound('success');
};

window.authorizeStockReception = async function() {
    if (!tempStagingItems || tempStagingItems.length === 0) {
        alert("No hay ningún producto en la lista de Carga Prevista para autorizar.");
        return;
    }

    if (!(await requireInventoryAuth('Autorizar ingreso de mercadería al inventario', { action: 'bulk', productName: 'Ingreso de mercadería' }))) {
        return;
    }

    // Validate that items have SKU (auto-generate for new items without code) and description
    const usedInStaging = new Set(tempStagingItems.map(i => i.sku));
    for (let i = 0; i < tempStagingItems.length; i++) {
        const it = tempStagingItems[i];
        if (!it.sku || !it.sku.trim()) {
            if (it.isNew) {
                it.sku = generateUniqueProductSku(usedInStaging);
                usedInStaging.add(it.sku);
            } else {
                alert(`El artículo #${i + 1} no tiene un Código/SKU válido. Por favor complétalo.`);
                return;
            }
        }
        if (!it.name || !it.name.trim()) {
            alert(`El artículo con SKU ${it.sku} no tiene descripción. Por favor complétala.`);
            return;
        }
    }

    let created = 0;
    let updated = 0;
    let totalUnits = 0;
    let totalCost = 0;
    const variantProductsPending = [];

    tempStagingItems.forEach(item => {
        const qty = Math.max(0.1, parseFloat(item.quantity) || 1);
        const cost = Math.max(0, parseFloat(item.cost) || 0);
        const price = Math.max(0, parseFloat(item.price) || 0);
        const priceWholesale = Math.max(0, parseFloat(item.priceWholesale) || 0);
        const skuUpper = item.sku.trim().toUpperCase();

        let prod = null;
        if (!item.isNew && item.id) {
            prod = state.products.find(p => p.id === item.id);
        }
        if (!prod) {
            prod = state.products.find(p => p.sku && p.sku.toUpperCase() === skuUpper);
        }

        if (prod) {
            // Update existing product
            if (productHasVariants(prod)) {
                // No se sabe a qué talle/color corresponde: se carga manualmente desde el producto
                variantProductsPending.push(`${prod.name} (+${qty})`);
            } else {
                prod.stock = (parseFloat(prod.stock) || 0) + qty;
            }
            prod.cost = cost;
            prod.price = price;
            prod.priceWholesale = priceWholesale;
            prod.priceDiscount = priceWholesale;
            prod.updatedAt = Date.now();
            if (item.category) prod.category = item.category;
            updated++;
        } else {
            // Create new product
            state.products.push({
                id: `p_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
                sku: skuUpper,
                name: item.name.trim(),
                category: item.category || 'Repuestos de Motor',
                cost: cost,
                price: price,
                priceWholesale: priceWholesale,
                priceDiscount: priceWholesale,
                stock: qty,
                stockMin: 5,
                stockWholesale: 0,
                stockMinWholesale: 5,
                isCombo: false,
                components: [],
                image: '',
                isFractional: false,
                updatedAt: Date.now()
            });
            created++;
        }

        totalUnits += qty;
        totalCost += (qty * cost);
    });

    const supplierId = document.getElementById('staging-supplier-select')?.value || null;
    const supplierObj = (state.suppliers || []).find(s => s.id === supplierId);
    const supplierName = supplierObj ? supplierObj.name : 'Distribuidor General';
    const invoiceNum = (document.getElementById('staging-invoice-num')?.value || '').trim() || 'S/N';

    // Log the reception in state.receptions
    if (!state.receptions) state.receptions = [];
    state.receptions.push({
        id: `rec_${Date.now()}`,
        date: new Date().toISOString(),
        invoiceNum,
        supplierId,
        supplierName,
        itemsCount: tempStagingItems.length,
        totalUnits,
        totalCost,
        items: tempStagingItems.map(i => ({
            sku: i.sku,
            name: i.name,
            quantity: i.quantity,
            cost: i.cost,
            price: i.price,
            isNew: i.isNew
        }))
    });

    // Cash inflows and outflows are registered manually from the Caja module (never automatically on AI invoice reception).

    saveDatabase();
    closeModal('modal-reception-ai');

    // Reset temporary variables
    tempStagingItems = [];
    tempReceptionFileBase64 = null;
    tempReceptionFile = null;

    // Refresh UI views
    inventoryPage = 1;
    renderInventory();
    if (typeof renderCajaDashboard === 'function') renderCajaDashboard();
    playScanSound('success');

    const currency = (state.settings && state.settings.currency) || '$';
    alert(`¡Carga de Stock Autorizada e Impactada con Éxito!\n\n` +
          `• ${created} repuestos nuevos creados en catálogo.\n` +
          `• ${updated} repuestos existentes con stock actualizado.\n` +
          `• Total de unidades ingresadas: ${totalUnits}\n` +
          `• Costo total de compra: ${currency}${totalCost.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` +
          (variantProductsPending.length > 0
              ? `\n\n⚠ Productos con talles/colores (su stock NO se sumó; cárguelo por combinación en Editar producto):\n• ${variantProductsPending.join('\n• ')}`
              : ''));
};

