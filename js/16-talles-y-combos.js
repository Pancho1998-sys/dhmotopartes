/* ==========================================================================
   EDITOR DE VARIANTES (TALLE / COLOR) EN FORMULARIO DE PRODUCTO
   ========================================================================== */
let tempProductVariants = [];

/**
 * Funciones activadas para la tienda desde el Panel SaaS (columna stores.features).
 * Devuelve null si todavía no se conocen (SQL 07 sin ejecutar o sin perfil).
 */
function getStoreFeatures() {
    const f = (typeof currentUserProfile !== 'undefined' && currentUserProfile && currentUserProfile.stores)
        ? currentUserProfile.stores.features : null;
    return (f && typeof f === 'object') ? f : null;
}

// Respaldo mientras no exista la configuración por tienda: se decidía por el nombre "HD Racing"
function storeNameLooksLikeHdRacing() {
    const storeName = (
        (typeof state !== 'undefined' && state && state.settings && state.settings.storeName) ||
        (typeof currentUserProfile !== 'undefined' && currentUserProfile && currentUserProfile.stores && currentUserProfile.stores.name) ||
        ''
    ).toLowerCase();
    return storeName.includes('hd racing') || storeName.includes('hdracing');
}

// Talles / colores (stock por combinación)
function isVariantsFeatureAllowedForStore() {
    const f = getStoreFeatures();
    if (f && Object.prototype.hasOwnProperty.call(f, 'variants')) return !!f.variants;
    return storeNameLooksLikeHdRacing();
}

// Código de autorización para modificar el inventario
function isInventoryPinRequiredForStore() {
    const f = getStoreFeatures();
    if (f && Object.prototype.hasOwnProperty.call(f, 'inventoryPin')) return !!f.inventoryPin;
    return storeNameLooksLikeHdRacing();
}

function syncVariantsSectionVisibility() {
    const variantsOn = isVariantsFeatureAllowedForStore();
    const section = document.getElementById('variants-section');
    if (section) {
        section.style.display = variantsOn ? '' : 'none';
    }
    const addBtnLabel = document.getElementById('inventory-add-product-label');
    if (addBtnLabel) {
        addBtnLabel.textContent = variantsOn ? 'Nuevo Producto' : 'Nuevo Repuesto / Herramienta';
    }
    const pinGroup = document.getElementById('set-inventory-pin-group');
    if (pinGroup) {
        // Solo en Modo Local: en la nube el código lo cambia el Administrador SaaS desde su panel
        const cloudSession = typeof isCloudStoreSession === 'function' && isCloudStoreSession();
        pinGroup.style.display = (isInventoryPinRequiredForStore() && !cloudSession) ? '' : 'none';
    }
}

/**
 * Pide la autorización del administrador antes de crear, editar o eliminar productos.
 *
 *  - Cajero (en la nube): SIEMPRE. El administrador escribe su código en esta PC y el
 *    servidor lo verifica (request_inventory_authorization), dejando un permiso de un
 *    solo uso para ESE producto. Sin ese permiso la base rechaza el cambio.
 *  - Administrador: solo si la tienda tiene "Exigir código" activado (Panel SaaS).
 *  - Modo Local (sin nube): se compara con el código guardado en la configuración local.
 *
 * opts: { action: 'create'|'edit'|'delete'|'bulk', productId, productName }
 */
function requireInventoryAuth(actionLabel = 'modificar el inventario', opts = {}) {
    const cloud = typeof isCloudStoreSession === 'function' && isCloudStoreSession();
    const isCashier = currentUserRole === 'cajero';
    if (!isCashier && !isInventoryPinRequiredForStore()) {
        return Promise.resolve(true);
    }

    // Verificador: devuelve { ok } o { ok:false, message, retry }
    const verify = cloud
        ? async (pin) => {
            let res;
            try {
                res = await supabaseClient.rpc('request_inventory_authorization', {
                    pin,
                    action: opts.action || 'bulk',
                    product_id: opts.productId || null,
                    product_name: opts.productName || null
                });
            } catch (e) {
                res = { error: e };
            }
            if (res.error) {
                const msg = String(res.error.message || res.error);
                if (/request_inventory_authorization|function|schema cache/i.test(msg)) {
                    // SQL 08 todavía sin ejecutar: el administrador sigue con el código de antes
                    if (!isCashier) {
                        const oldPin = ((state && state.settings && state.settings.inventoryAuthPin) || '1234').toString().trim();
                        return pin === oldPin ? { ok: true } : { ok: false, retry: true, message: 'Código incorrecto. Intente nuevamente.' };
                    }
                    return { ok: false, retry: false, message: 'Falta ejecutar el SQL 08 en Supabase (autorización del administrador).' };
                }
                return { ok: false, retry: true, message: 'No se pudo verificar el código: ' + msg };
            }
            const d = res.data || {};
            if (d.ok) return { ok: true };
            if (d.error === 'SIN_CODIGO') {
                // Sin código configurado: el administrador sigue pudiendo trabajar; el cajero no.
                if (!isCashier) return { ok: true };
                return { ok: false, retry: false, message: 'Esta tienda todavía no tiene código de autorización. Pedile al Administrador SaaS que lo configure.' };
            }
            if (d.error === 'BLOQUEADO') {
                const min = Math.max(1, Math.ceil((d.seconds || 300) / 60));
                return { ok: false, retry: false, message: `Demasiados códigos incorrectos. Autorización bloqueada por ${min} minuto${min === 1 ? '' : 's'}.` };
            }
            const left = d.remaining;
            return { ok: false, retry: true, message: 'Código incorrecto.' + (left ? ` Quedan ${left} intento${left === 1 ? '' : 's'}.` : '') };
        }
        : async (pin) => {
            const expectedPin = ((state && state.settings && state.settings.inventoryAuthPin) || '1234').toString().trim();
            return pin === expectedPin ? { ok: true } : { ok: false, retry: true, message: 'Código incorrecto. Intente nuevamente.' };
        };

    const modal = document.getElementById('modal-inventory-auth');
    const form = document.getElementById('inventory-auth-form');
    const input = document.getElementById('inventory-auth-pin-input');
    const errorEl = document.getElementById('inventory-auth-error');
    const labelEl = document.getElementById('inventory-auth-action-label');
    const cancelBtn = document.getElementById('inventory-auth-cancel-btn');
    const closeBtn = document.getElementById('inventory-auth-close-btn');
    const submitBtn = form ? form.querySelector('button[type="submit"]') : null;
    const who = isCashier ? 'Pedile al administrador que escriba su código.' : 'Ingrese el código de persona autorizada.';
    const productTxt = opts.productName ? ` "${opts.productName}"` : '';

    if (!modal || !form || !input) {
        const entered = prompt(`Autorización requerida (${actionLabel}${productTxt}). ${who}`);
        if (entered === null) return Promise.resolve(false);
        return verify(entered.trim()).then(r => {
            if (!r.ok) alert(r.message);
            return r.ok;
        });
    }

    return new Promise((resolve) => {
        if (labelEl) labelEl.textContent = `Acción: ${actionLabel}${productTxt}. ${who}`;
        if (errorEl) errorEl.style.display = 'none';
        input.value = '';
        input.disabled = false;
        if (submitBtn) submitBtn.disabled = false;
        modal.classList.add('active');
        if (window.lucide) lucide.createIcons();
        setTimeout(() => input.focus(), 50);

        let busy = false;
        const cleanup = (result) => {
            form.removeEventListener('submit', onSubmit);
            if (cancelBtn) cancelBtn.removeEventListener('click', onCancel);
            if (closeBtn) closeBtn.removeEventListener('click', onCancel);
            document.removeEventListener('keydown', onKeyDown);
            modal.classList.remove('active');
            input.value = '';
            resolve(result);
        };

        const showError = (msg) => {
            if (errorEl) {
                errorEl.textContent = msg;
                errorEl.style.display = 'block';
            }
            if (typeof playScanSound === 'function') playScanSound('fail');
        };

        const onSubmit = async (ev) => {
            ev.preventDefault();
            if (busy) return;
            busy = true;
            if (submitBtn) submitBtn.disabled = true;
            const r = await verify(input.value.trim());
            busy = false;
            if (submitBtn) submitBtn.disabled = false;
            if (r.ok) {
                cleanup(true);
                return;
            }
            showError(r.message);
            if (r.retry) {
                input.value = '';
                input.focus();
            } else {
                input.disabled = true;
                if (submitBtn) submitBtn.disabled = true;
            }
        };

        const onCancel = () => cleanup(false);
        const onKeyDown = (ev) => {
            if (ev.key === 'Escape') cleanup(false);
        };

        form.addEventListener('submit', onSubmit);
        if (cancelBtn) cancelBtn.addEventListener('click', onCancel);
        if (closeBtn) closeBtn.addEventListener('click', onCancel);
        document.addEventListener('keydown', onKeyDown);
    });
}

function isVariantsEditorEnabled() {
    if (!isVariantsFeatureAllowedForStore()) return false;
    const cb = document.getElementById('prod-has-variants');
    return !!(cb && cb.checked);
}

function escapeVariantText(text) {
    return (text || '').toString().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function updateVariantsTotalStock() {
    const stockInput = document.getElementById('prod-stock');
    if (!stockInput || !isVariantsEditorEnabled()) return;
    stockInput.value = tempProductVariants.reduce((sum, v) => sum + (parseInt(v.stock, 10) || 0), 0);
    stockInput.readOnly = true;
}

window.renderVariantsEditor = function() {
    const body = document.getElementById('variants-table-body');
    if (!body) return;
    if (tempProductVariants.length === 0) {
        body.innerHTML = `<tr><td colspan="4" class="text-muted small" style="text-align: center; padding: 10px;">Sin combinaciones. Agregue talle y/o color con su stock.</td></tr>`;
    } else {
        body.innerHTML = tempProductVariants.map((v, idx) => `
            <tr>
                <td>${escapeVariantText(v.size) || '<span class="text-muted">—</span>'}</td>
                <td>${escapeVariantText(v.color) || '<span class="text-muted">—</span>'}</td>
                <td><input type="number" min="0" step="1" value="${parseInt(v.stock, 10) || 0}" style="width: 90px; padding: 4px 6px;" oninput="updateTempVariantStock(${idx}, this.value)"></td>
                <td><button type="button" class="btn-icon" title="Quitar" onclick="removeTempVariant(${idx})"><i data-lucide="trash-2" style="width: 15px; height: 15px;"></i></button></td>
            </tr>`).join('');
    }
    updateVariantsTotalStock();
    if (window.lucide) lucide.createIcons();
};

window.updateTempVariantStock = function(idx, value) {
    if (!tempProductVariants[idx]) return;
    tempProductVariants[idx].stock = Math.max(0, parseInt(value, 10) || 0);
    updateVariantsTotalStock();
};

window.removeTempVariant = function(idx) {
    tempProductVariants.splice(idx, 1);
    window.renderVariantsEditor();
};

function addTempVariantFromInputs() {
    const sizeEl = document.getElementById('variant-new-size');
    const colorEl = document.getElementById('variant-new-color');
    const stockEl = document.getElementById('variant-new-stock');
    const size = sizeEl ? sizeEl.value.trim() : '';
    const color = colorEl ? colorEl.value.trim() : '';
    const stock = Math.max(0, parseInt(stockEl ? stockEl.value : '0', 10) || 0);

    if (!size && !color) {
        alert('Ingrese al menos un talle o un color.');
        if (sizeEl) sizeEl.focus();
        return;
    }
    const norm = (s) => s.trim().toLowerCase();
    const duplicate = tempProductVariants.find(v => norm(v.size || '') === norm(size) && norm(v.color || '') === norm(color));
    if (duplicate) {
        alert(`La combinación "${getVariantLabel({ size, color })}" ya existe. Modifique su stock en la tabla.`);
        return;
    }

    tempProductVariants.push({
        id: `v_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        size,
        color,
        stock
    });
    if (colorEl) colorEl.value = '';
    if (stockEl) stockEl.value = '';
    window.renderVariantsEditor();
    if (colorEl && size) colorEl.focus(); else if (sizeEl) sizeEl.focus();
}

window.setVariantsEditorState = function(enabled, variants = []) {
    syncVariantsSectionVisibility();
    const allowed = isVariantsFeatureAllowedForStore();
    const effectiveEnabled = allowed && !!enabled;

    const cb = document.getElementById('prod-has-variants');
    const editor = document.getElementById('variants-editor');
    const stockInput = document.getElementById('prod-stock');
    tempProductVariants = effectiveEnabled ? (variants || []).map(v => ({ ...v })) : [];
    if (cb) cb.checked = effectiveEnabled;
    if (editor) editor.style.display = effectiveEnabled ? 'block' : 'none';
    ['variant-new-size', 'variant-new-color', 'variant-new-stock'].forEach(fid => {
        const el = document.getElementById(fid);
        if (el) el.value = '';
    });
    if (effectiveEnabled) {
        window.renderVariantsEditor();
    } else if (stockInput) {
        const isCombo = document.getElementById('prod-type-combo');
        stockInput.readOnly = !!(isCombo && isCombo.checked);
    }
};

function initVariantsEditorListeners() {
    const cb = document.getElementById('prod-has-variants');
    if (cb) {
        cb.addEventListener('change', () => {
            if (cb.checked) {
                const isCombo = document.getElementById('prod-type-combo');
                const isFractional = document.getElementById('prod-is-fractional');
                if ((isCombo && isCombo.checked) || (isFractional && isFractional.checked)) {
                    alert('Los talles/colores solo se pueden usar en productos simples no fraccionables.');
                    cb.checked = false;
                    return;
                }
                window.setVariantsEditorState(true, tempProductVariants);
            } else {
                window.setVariantsEditorState(false, tempProductVariants);
            }
        });
    }
    const addBtn = document.getElementById('variant-add-btn');
    if (addBtn) addBtn.addEventListener('click', addTempVariantFromInputs);
    ['variant-new-size', 'variant-new-color', 'variant-new-stock'].forEach(fid => {
        const el = document.getElementById(fid);
        if (el) {
            el.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault(); // evitar que Enter envíe el formulario del producto
                    addTempVariantFromInputs();
                }
            });
        }
    });
}

window.getComboStock = function(comboProduct, stockSource = 'local') {
    if (!comboProduct.components || comboProduct.components.length === 0) return 0;
    let minStock = Infinity;
    comboProduct.components.forEach(comp => {
        const realProduct = state.products.find(p => p.id === comp.id);
        if (realProduct) {
            const currentStock = stockSource === 'wholesale' ? (realProduct.stockWholesale || 0) : realProduct.stock;
            const maxCombosFromComp = Math.floor(currentStock / comp.quantity);
            if (maxCombosFromComp < minStock) {
                minStock = maxCombosFromComp;
            }
        } else {
            minStock = 0; // component product missing
        }
    });
    return minStock === Infinity ? 0 : minStock;
};

window.updateComboComponentsTable = function() {
    const tbody = document.getElementById('combo-components-tbody');
    const currency = state.settings.currency || '$';
    if (!tbody) return;

    if (tempComboComponents.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="5" class="text-center text-muted" style="padding: 15px;">
                    No hay componentes agregados a este combo.
                </td>
            </tr>
        `;
        document.getElementById('combo-suggested-prices').textContent = "Componentes sumados: L2 Costo $0.00 | L1 Público $0.00";
        return;
    }

    let html = '';
    let totalCost = 0;
    let totalPrice = 0;

    tempComboComponents.forEach((comp, idx) => {
        const itemTotalCost = comp.cost * comp.quantity;
        const itemTotalPrice = comp.price * comp.quantity;
        totalCost += itemTotalCost;
        totalPrice += itemTotalPrice;

        html += `
            <tr>
                <td style="font-weight: 700;">${comp.sku}</td>
                <td>${comp.name}</td>
                <td class="text-center">
                    <input type="number" min="1" value="${comp.quantity}" style="width: 60px; padding: 4px; text-align: center; margin: 0;" onchange="updateComboComponentQty(${idx}, this.value)">
                </td>
                <td class="text-right">${currency}${comp.price.toFixed(2)}</td>
                <td class="text-center">
                    <button type="button" class="btn btn-icon" style="color: var(--danger); padding: 4px;" onclick="removeComboComponent(${idx})">
                        <i data-lucide="trash-2" style="width: 14px; height: 14px;"></i>
                    </button>
                </td>
            </tr>
        `;
    });

    tbody.innerHTML = html;
    document.getElementById('combo-suggested-prices').textContent = `Componentes sumados: L2 Costo ${currency}${totalCost.toFixed(2)} | L1 Público ${currency}${totalPrice.toFixed(2)}`;
    
    const applyBtn = document.getElementById('combo-apply-suggested-btn');
    if (applyBtn) {
        applyBtn.dataset.cost = totalCost;
        applyBtn.dataset.price = totalPrice;
        applyBtn.dataset.wholesale = totalPrice * 0.9;
    }

    if (window.lucide) lucide.createIcons();
};

window.updateComboComponentQty = function(idx, val) {
    const qty = parseInt(val) || 1;
    if (tempComboComponents[idx]) {
        tempComboComponents[idx].quantity = qty;
        window.updateComboComponentsTable();
    }
};

window.removeComboComponent = function(idx) {
    tempComboComponents.splice(idx, 1);
    window.updateComboComponentsTable();
};

window.handleComboSearch = function(e) {
    const query = e.target.value.trim();
    const resultsContainer = document.getElementById('combo-search-results');
    if (!resultsContainer) return;

    if (!query) {
        resultsContainer.innerHTML = '';
        resultsContainer.style.display = 'none';
        return;
    }

    const currentProdId = document.getElementById('product-id-field').value;

    const matches = filterAndRankProducts(state.products, query, {
        extraFilter: p => !p.isCombo && p.id !== currentProdId
    });

    if (matches.length === 0) {
        resultsContainer.innerHTML = '<div style="padding: 10px; color: var(--text-muted); font-size: 13px;">No se encontraron productos simples.</div>';
        resultsContainer.style.display = 'block';
        return;
    }

    let html = '';
    matches.slice(0, 5).forEach(p => {
        html += `
            <div class="search-result-item" style="padding: 10px; cursor: pointer; border-bottom: 1px solid var(--border-color); font-size: 13px; display: flex; justify-content: space-between; align-items: center;" onclick="addComboComponentById('${p.id}')" onmouseover="this.style.background='rgba(31,41,55,0.8)'" onmouseout="this.style.background='transparent'">
                <div>
                    <span style="font-weight: 700;">${p.sku}</span> - <span>${p.name}</span>
                </div>
                <span style="font-weight: 600; color: var(--primary);">${state.settings.currency}${p.price.toFixed(2)}</span>
            </div>
        `;
    });
    
    resultsContainer.innerHTML = html;
    resultsContainer.style.display = 'block';
};

window.addComboComponentById = function(prodId) {
    const p = state.products.find(prod => prod.id === prodId);
    if (!p) return;

    const exists = tempComboComponents.find(comp => comp.id === prodId);
    if (exists) {
        exists.quantity += 1;
    } else {
        tempComboComponents.push({
            id: p.id,
            sku: p.sku,
            name: p.name,
            price: p.price,
            cost: p.cost,
            quantity: 1
        });
    }

    const searchInput = document.getElementById('combo-search-input');
    if (searchInput) searchInput.value = '';
    const resultsContainer = document.getElementById('combo-search-results');
    if (resultsContainer) {
        resultsContainer.innerHTML = '';
        resultsContainer.style.display = 'none';
    }

    window.updateComboComponentsTable();
};

