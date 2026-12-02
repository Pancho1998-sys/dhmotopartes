/* ==========================================================================
   DHMotopartes - Core Logic & State Management
   ========================================================================== */

// Performance: Coalesce lucide.createIcons() calls into a single animation frame
// and skip scanning the DOM when no un-rendered <i data-lucide> elements exist.
if (typeof window !== 'undefined' && window.lucide && typeof window.lucide.createIcons === 'function') {
    const _origCreateIcons = window.lucide.createIcons.bind(window.lucide);
    let _lucideScheduled = false;
    window.lucide.createIcons = function(opts) {
        if (opts) {
            return _origCreateIcons(opts);
        }
        if (_lucideScheduled) return;
        _lucideScheduled = true;
        const run = () => {
            _lucideScheduled = false;
            if (document.querySelector('i[data-lucide]')) {
                _origCreateIcons();
            }
        };
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(run);
        } else {
            setTimeout(run, 16);
        }
    };
}

// App State Definition
const DEFAULT_STATE = {
    products: [],
    cart: [],
    sales: [],
    customers: [],
    suppliers: [],
    cashMovements: [],
    cashClosures: [],
    receptions: [],
    settings: {
        storeName: "Bigtech",
        storeAddress: "Av. Libertador 2450, Ciudad",
        storePhone: "+54 9 11 5555-1234",
        storeAlias: "DHMOTOPARTES",
        storeHolder: "DANIEL OSCAR HIDALGO",
        currency: "$",
        storeTax: 15,
        categories: ['Sistema Eléctrico', 'Repuestos de Motor', 'Frenos', 'Transmisión', 'Herramientas', 'Accesorios', 'Aceites'],
        geminiApiKey: "",
        logo: "",
        cardBgType: "default",
        cardBgColor: "#1f2937",
        cardBgColorHover: "#26354a",
        cardBgImage: ""
    }
};

let state = JSON.parse(JSON.stringify(DEFAULT_STATE));

// Dynamic Database Key helper
function getStorageKey() {
    return myStoreId ? `dhmotopartes_db_${myStoreId}` : 'dhmotopartes_db';
}

function isStorageQuotaError(e) {
    return !!e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014 ||
        /quota/i.test(String(e.message || '')));
}

// Libera espacio de localStorage borrando solo copias que se pueden volver a bajar:
// bases de sincronización y cachés de OTRAS tiendas que no tienen cambios pendientes.
// Nunca toca la copia de Modo Local ('dhmotopartes_db') ni datos sin subir.
function freeLocalStorageSpace() {
    const currentKey = getStorageKey();
    const toRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;
        if (k.startsWith('dhmotopartes_sync_base_')) { toRemove.push(k); continue; }
        const m = /^dhmotopartes_db_(.+)$/.exec(k);
        if (m && k !== currentKey && localStorage.getItem('dhmotopartes_needs_sync_' + m[1]) !== 'true') {
            toRemove.push(k);
        }
    }
    toRemove.forEach(k => { try { localStorage.removeItem(k); } catch (e) { /* ignorar */ } });
    if (toRemove.length) console.warn('localStorage lleno: se liberaron copias recuperables de la nube:', toRemove);
    return toRemove.length;
}

// Guarda la copia local de la tienda. NUNCA lanza error: si no hay espacio libera
// copias recuperables y reintenta; si igual no entra, avisa y devuelve false
// (la carga y el guardado en la nube siguen funcionando).
function saveLocalCache(key, value) {
    const k = key || getStorageKey();
    const raw = typeof value === 'string' ? value : JSON.stringify(value === undefined ? state : value);
    try {
        localStorage.setItem(k, raw);
        return true;
    } catch (e) {
        if (!isStorageQuotaError(e)) { console.warn('No se pudo guardar la copia local:', e); return false; }
        if (freeLocalStorageSpace() > 0) {
            try { localStorage.setItem(k, raw); return true; } catch (e2) { /* sigue sin entrar */ }
        }
        console.warn(`Sin espacio en el navegador para la copia local (${Math.round(raw.length / 1024)} KB). Se sigue trabajando con la nube.`);
        return false;
    }
}

function resetStateToDefault() {
    state = JSON.parse(JSON.stringify(DEFAULT_STATE));
    // Clear temporary brand variables to prevent assets leaking between stores
    tempLogoBase64 = null;
    tempCardBgImageBase64 = null;
    tempProductImageBase64 = "";
    activeCatalogCategory = '';
    // Reset pagination counters
    inventoryPage = 1;
    customersPage = 1;
    suppliersPage = 1;
    historyPage = 1;
    cajaPage = 1;
}

function ensureStateProperties(loadedState) {
    if (!loadedState) return JSON.parse(JSON.stringify(DEFAULT_STATE));
    if (!loadedState.products) {
        loadedState.products = [];
    } else {
        loadedState.products.forEach(p => {
            if (p.priceWholesale === undefined) {
                p.priceWholesale = p.priceDiscount !== undefined ? p.priceDiscount : 0;
            }
            if (p.priceDiscount === undefined) {
                p.priceDiscount = p.priceWholesale;
            }
            if (p.isCombo === undefined) p.isCombo = false;
            if (!p.components) p.components = [];
            if (p.stockWholesale === undefined) p.stockWholesale = 0;
            if (p.stockMinWholesale === undefined) p.stockMinWholesale = 5;
        });
    }
    if (!loadedState.cart) loadedState.cart = [];
    if (!loadedState.sales) loadedState.sales = [];
    if (!loadedState.customers) {
        loadedState.customers = [];
    } else {
        loadedState.customers.forEach(c => {
            if (c.deuda === undefined) c.deuda = 0;
            if (c.hasCreditAccount === undefined) c.hasCreditAccount = true;
            if (c.creditLimit === undefined) c.creditLimit = 0;
            if (!c.ctaCteMovements) c.ctaCteMovements = [];
        });
    }
    if (!loadedState.suppliers) loadedState.suppliers = [];
    if (!loadedState.cashMovements) loadedState.cashMovements = [];
    if (!loadedState.cashClosures) loadedState.cashClosures = [];
    if (!loadedState.receptions) loadedState.receptions = [];
    if (!loadedState.settings) {
        loadedState.settings = JSON.parse(JSON.stringify(DEFAULT_STATE.settings));
    } else {
        const defaultSettings = DEFAULT_STATE.settings;
        for (let key in defaultSettings) {
            if (loadedState.settings[key] === undefined) {
                loadedState.settings[key] = defaultSettings[key];
            }
        }
    }
    if (loadedState.settings.geminiApiKey === undefined) {
        loadedState.settings.geminiApiKey = "";
    }
    if (!loadedState.settings.storeAlias) {
        loadedState.settings.storeAlias = "DHMOTOPARTES";
    }
    if (!loadedState.settings.storeHolder) {
        loadedState.settings.storeHolder = "DANIEL OSCAR HIDALGO";
    }
    // Ensure 'Aceites' is in the categories list
    if (loadedState.settings.categories && !loadedState.settings.categories.includes('Aceites')) {
        loadedState.settings.categories.push('Aceites');
    }
    return loadedState;
}

let supabaseSyncActive = false;
let isSyncing = false;

// Temporary branding variables
let tempLogoBase64 = null;
let tempCardBgImageBase64 = null;
let tempProductImageBase64 = "";
let activeCatalogCategory = '';
let activeSaasStoreSettings = null;

// Pagination state
let inventoryPage = 1;
const itemsPerPage = 8;
let customersPage = 1;
let suppliersPage = 1;
let historyPage = 1;
let cajaPage = 1;
let posPage = 1;
const posItemsPerPage = 16;
let posSelectedCardIndex = -1;
let posDisplayedProducts = [];

/**
 * Normalizes text for fast accent-insensitive, whitespace-clean searching.
 */
function normalizeSearchText(text) {
    return String(text || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Computes a relevance score (>= 0) if product matches all query tokens, or -1 if it does not match.
 */
function getProductMatchScore(product, normalizedQuery, tokens, stockSource = null) {
    if (!tokens || tokens.length === 0) return 0;

    const cacheKey = `${product.sku || ''}|${product.name || ''}|${product.category || ''}`;
    let cached = product._searchNorm;
    if (!cached || cached.key !== cacheKey) {
        const sku = normalizeSearchText(product.sku);
        const name = normalizeSearchText(product.name);
        const category = normalizeSearchText(product.category);
        cached = {
            key: cacheKey,
            sku,
            name,
            category,
            haystack: `${sku} ${name} ${category}`.trim()
        };
        Object.defineProperty(product, '_searchNorm', {
            value: cached,
            writable: true,
            configurable: true,
            enumerable: false
        });
    }

    const { sku, name, haystack } = cached;

    if (!tokens.every(t => haystack.includes(t))) {
        return -1;
    }

    let score = 1;
    if (sku === normalizedQuery) score += 1000;
    else if (sku.startsWith(normalizedQuery)) score += 500;
    else if (sku.includes(normalizedQuery)) score += 250;

    if (name.startsWith(normalizedQuery)) score += 200;
    else if (name.includes(normalizedQuery)) score += 120;

    if (tokens.every(t => name.includes(t))) score += 60;

    tokens.forEach(t => {
        if (haystack.startsWith(t) || haystack.includes(` ${t}`)) {
            score += 20;
        }
    });

    if (stockSource) {
        const stock = (product.isCombo && typeof window.getComboStock === 'function')
            ? window.getComboStock(product, stockSource)
            : (stockSource === 'wholesale' ? (product.stockWholesale || 0) : (product.stock || 0));
        if (stock > 0) score += 15;
    }

    return score;
}

/**
 * Filters and ranks products using multi-word, accent-insensitive matching across SKU, name and category.
 */
function filterAndRankProducts(products, rawQuery, options = {}) {
    const { category = '', stockSource = null, extraFilter = null } = options;
    const normalizedQuery = normalizeSearchText(rawQuery);
    const tokens = normalizedQuery ? normalizedQuery.split(' ') : [];

    const matched = [];
    (products || []).forEach((p, idx) => {
        if (category && p.category !== category) return;
        if (extraFilter && !extraFilter(p)) return;
        const score = getProductMatchScore(p, normalizedQuery, tokens, stockSource);
        if (score >= 0) {
            matched.push({ product: p, score, idx });
        }
    });

    if (tokens.length > 0) {
        matched.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
    }

    return matched.map(m => m.product);
}

function getActiveModalId() {
    const activeModals = document.querySelectorAll('.modal-backdrop.active');
    if (!activeModals || activeModals.length === 0) return null;
    return activeModals[activeModals.length - 1].id || null;
}

function isPOSViewActive() {
    const posView = document.getElementById('view-pos');
    return (posView && posView.classList.contains('active-view')) || window.location.hash === '#pos';
}

function focusPOSSearch(selectAll = false) {
    if (!isPOSViewActive()) return;
    const input = document.getElementById('pos-search-input');
    if (!input) return;
    input.focus();
    if (selectAll && input.value) {
        input.select();
    }
}

let posQuickForceMode = null; // null (auto) | 'amount' | 'qty'
let lastPOSQuickLeftRaw = '';

function clearPOSSearch(keepFocus = true) {
    const input = document.getElementById('pos-search-input');
    const clearBtn = document.getElementById('pos-clear-search');
    if (!input) return;
    input.value = '';
    if (clearBtn) clearBtn.style.display = 'none';
    posPage = 1;
    posSelectedCardIndex = -1;
    posQuickForceMode = null;
    lastPOSQuickLeftRaw = '';
    renderPOSProductGrid();
    if (keepFocus) input.focus();
}

/* ==========================================================================
   VARIANTES (TALLE / COLOR) CON STOCK POR COMBINACIÓN
   - product.variants = [{ id, size, color, stock }]
   - product.stock (local) se mantiene como la suma de las variantes
   - Las líneas del carrito llevan variantId + key única (id::variantId)
   ========================================================================== */
function productHasVariants(product) {
    return !!(product && !product.isCombo && !product.isFractional && Array.isArray(product.variants) && product.variants.length > 0);
}

function getVariantLabel(variant) {
    if (!variant) return '';
    const label = [variant.size, variant.color].map(x => (x || '').toString().trim()).filter(Boolean).join(' / ');
    return label || 'Única';
}

function findProductVariant(product, variantId) {
    if (!productHasVariants(product) || !variantId) return null;
    return product.variants.find(v => v.id === variantId) || null;
}

function syncProductStockFromVariants(product) {
    if (!productHasVariants(product)) return;
    product.stock = product.variants.reduce((sum, v) => sum + (parseInt(v.stock, 10) || 0), 0);
}

// Suma (delta > 0) o descuenta (delta < 0) stock de una variante y recalcula el total del producto.
function applyVariantStockDelta(product, variantId, delta) {
    const variant = findProductVariant(product, variantId);
    if (!variant) return false;
    variant.stock = Math.max(0, (parseInt(variant.stock, 10) || 0) + Math.round(delta));
    syncProductStockFromVariants(product);
    return true;
}

function getCartItemKey(item) {
    return (item && (item.key || item.id)) || '';
}

function getPOSStockSource() {
    const stockSourceSelect = document.getElementById('cart-stock-source-select');
    return stockSourceSelect ? stockSourceSelect.value : 'local';
}

// Stock máximo para una línea del carrito: la variante (stock local) o el producto.
function getCartLineMaxStock(product, variantId) {
    if (variantId && productHasVariants(product) && getPOSStockSource() !== 'wholesale') {
        const variant = findProductVariant(product, variantId);
        return variant ? (parseInt(variant.stock, 10) || 0) : 0;
    }
    return getPOSProductStock(product);
}

let variantPickerContext = null;

window.openVariantPicker = function(product, qty = 1, goToCheckout = false) {
    if (!productHasVariants(product)) return;
    variantPickerContext = { productId: product.id, qty: qty > 0 ? Math.round(qty) : 1, goToCheckout };

    const currency = (state.settings && state.settings.currency) || '$';
    const titleEl = document.getElementById('variant-picker-product-name');
    const subEl = document.getElementById('variant-picker-subtitle');
    const listEl = document.getElementById('variant-picker-list');
    if (titleEl) titleEl.textContent = product.name;
    if (subEl) subEl.textContent = `SKU: ${product.sku || '---'} · ${currency}${(getPOSProductUnitPrice(product) || 0).toFixed(2)} · Cantidad: ${variantPickerContext.qty}`;
    if (!listEl) return;

    const useVariantStock = getPOSStockSource() !== 'wholesale';
    listEl.innerHTML = product.variants.map(v => {
        const key = `${product.id}::${v.id}`;
        const inCart = state.cart.filter(item => getCartItemKey(item) === key).reduce((s, item) => s + item.quantity, 0);
        const available = useVariantStock ? Math.max(0, (parseInt(v.stock, 10) || 0) - inCart) : null;
        const disabled = useVariantStock && available < variantPickerContext.qty;
        const safeLabel = getVariantLabel(v).replace(/</g, '&lt;');
        const stockText = useVariantStock ? (available > 0 ? `Disponibles: ${available}` : 'Sin stock') : 'Stock mayorista';
        return `
            <button type="button" class="btn ${disabled ? 'btn-secondary' : 'btn-primary'}" ${disabled ? 'disabled' : ''}
                onclick="pickVariantForCart('${v.id}')"
                style="display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; padding: 12px 8px; min-height: 64px; ${disabled ? 'opacity: 0.45; cursor: not-allowed;' : ''}">
                <strong style="font-size: 14px;">${safeLabel}</strong>
                <span style="font-size: 11px; opacity: 0.85;">${stockText}</span>
            </button>`;
    }).join('');

    openModal('modal-variant-picker');
    setTimeout(() => {
        const firstEnabled = listEl.querySelector('button:not([disabled])');
        if (firstEnabled) firstEnabled.focus();
    }, 120);
};

window.pickVariantForCart = function(variantId) {
    if (!variantPickerContext) return;
    const { productId, qty, goToCheckout } = variantPickerContext;
    variantPickerContext = null;
    closeModal('modal-variant-picker', false);
    const added = window.addCartItem(productId, true, variantId, qty);
    if (added && goToCheckout) {
        openCheckoutModal();
    } else if (typeof isPOSViewActive === 'function' && isPOSViewActive()) {
        focusPOSSearch(false);
    }
};

function getPOSProductStock(product) {
    if (!product) return 0;
    const stockSourceSelect = document.getElementById('cart-stock-source-select');
    const stockSource = stockSourceSelect ? stockSourceSelect.value : 'local';
    return (product.isCombo && typeof window.getComboStock === 'function')
        ? window.getComboStock(product, stockSource)
        : (stockSource === 'wholesale' ? (product.stockWholesale || 0) : (product.stock || 0));
}

function getPOSProductUnitPrice(product) {
    if (!product) return 0;
    const priceListSelect = document.getElementById('cart-price-list-select');
    const priceKey = priceListSelect ? priceListSelect.value : 'price';
    if (priceKey === 'priceWholesale') {
        return parseFloat(product.priceWholesale) || parseFloat(product.price) || 0;
    }
    return parseFloat(product.price) || 0;
}

/**
 * Parses quick POS search expressions like "2000 * aceite", "$1500 * ACE01", or "0.5 * aceite".
 */
function parsePOSQuickExpression(rawInput) {
    const raw = String(rawInput || '');
    const trimmed = raw.trim();
    if (!trimmed || !trimmed.includes('*')) {
        return { hasExpr: false, searchQuery: raw };
    }

    // If the full string matches an existing SKU literally, treat as normal search
    if (typeof state !== 'undefined' && Array.isArray(state.products)) {
        const exactFullSku = state.products.find(p => (p.sku || '').trim().toUpperCase() === trimmed.toUpperCase());
        if (exactFullSku) {
            return { hasExpr: false, searchQuery: raw };
        }
    }

    const starIdx = raw.indexOf('*');
    const leftRaw = raw.slice(0, starIdx).trim();
    const rightRaw = raw.slice(starIdx + 1).trim();
    if (!leftRaw) {
        return { hasExpr: false, searchQuery: raw };
    }

    const explicitMoney = leftRaw.includes('$');
    const withoutDollar = leftRaw.replace(/\$/g, '').trim();
    const explicitQty = /(?:^|\d)\s*(?:u|un|uds|l|lt|lts|m|mt|mts|kg|g|cant)\s*$/i.test(withoutDollar);
    const cleanedNum = withoutDollar
        .replace(/\s*(?:u|un|uds|l|lt|lts|m|mt|mts|kg|g|cant)\s*$/i, '')
        .replace(/,/g, '.')
        .replace(/\s+/g, '');

    if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(cleanedNum)) {
        return { hasExpr: false, searchQuery: raw };
    }

    const value = parseFloat(cleanedNum);
    if (isNaN(value) || value <= 0) {
        return { hasExpr: false, searchQuery: raw };
    }

    if (leftRaw !== lastPOSQuickLeftRaw) {
        lastPOSQuickLeftRaw = leftRaw;
        posQuickForceMode = null;
    }

    return {
        hasExpr: true,
        value,
        rawLeft: leftRaw,
        hasDecimal: /[.,]/.test(cleanedNum),
        explicitMoney,
        explicitQty,
        searchQuery: rightRaw
    };
}

/**
 * Resolves a quick expression against a concrete product (amount vs quantity, calculated qty & stock check).
 */
function resolvePOSQuickExpression(product, expr) {
    if (!product || !expr || !expr.hasExpr) return null;

    const unitPrice = getPOSProductUnitPrice(product);
    const maxStock = getPOSProductStock(product);
    // Suma todas las líneas del producto (un producto con talles puede tener varias líneas)
    const alreadyInCartQty = state.cart
        .filter(item => item.id === product.id)
        .reduce((sum, item) => sum + (item.quantity || 0), 0);

    let mode = 'qty';
    if (!product.isFractional) {
        if (expr.explicitMoney) {
            return {
                valid: false,
                error: `"${product.name}" no es fraccionable; ingresa la cantidad sin $ (ej: 2 * ${product.sku}).`
            };
        }
        if (!Number.isInteger(expr.value)) {
            return {
                valid: false,
                error: `"${product.name}" no es fraccionable y no admite decimales.`
            };
        }
        mode = 'qty';
    } else {
        if (expr.explicitMoney) {
            mode = 'amount';
        } else if (expr.explicitQty) {
            mode = 'qty';
        } else if (posQuickForceMode === 'amount' || posQuickForceMode === 'qty') {
            mode = posQuickForceMode;
        } else if (expr.hasDecimal) {
            mode = 'qty';
        } else if (expr.value > maxStock || expr.value >= 50) {
            mode = 'amount';
        } else {
            mode = 'qty';
        }
    }

    let qty = 0;
    let totalAmount = 0;
    if (mode === 'amount') {
        if (unitPrice <= 0) {
            return { valid: false, error: `"${product.name}" tiene precio $0.00 y no puede fraccionarse por dinero.` };
        }
        qty = Math.round((expr.value / unitPrice) * 10000) / 10000;
        totalAmount = Math.round(expr.value * 100) / 100;
    } else {
        qty = Math.round(expr.value * 10000) / 10000;
        totalAmount = Math.round((qty * unitPrice) * 100) / 100;
    }

    if (qty <= 0) {
        return { valid: false, error: 'El importe ingresado resulta en cantidad 0.' };
    }

    const remainingStock = Math.max(0, Math.round((maxStock - alreadyInCartQty) * 10000) / 10000);
    const exceedsStock = (alreadyInCartQty + qty) > (maxStock + 0.0001);
    if (exceedsStock) {
        return {
            valid: false,
            mode,
            qty,
            totalAmount,
            unitPrice,
            maxStock,
            remainingStock,
            error: `Stock insuficiente de "${product.name}". Disponible restante: ${remainingStock}.`
        };
    }

    return {
        valid: true,
        mode,
        qty,
        totalAmount,
        unitPrice,
        maxStock,
        remainingStock,
        error: null
    };
}

window.togglePOSQuickMode = function() {
    const input = document.getElementById('pos-search-input');
    const expr = parsePOSQuickExpression(input ? input.value : '');
    if (!expr.hasExpr) return;

    const targetIdx = posSelectedCardIndex >= 0 && posSelectedCardIndex < posDisplayedProducts.length ? posSelectedCardIndex : 0;
    const product = posDisplayedProducts[targetIdx];
    if (!product || !product.isFractional) return;

    const current = resolvePOSQuickExpression(product, expr);
    posQuickForceMode = (current && current.mode === 'amount') ? 'qty' : 'amount';
    renderPOSQuickCalcPreview(expr);
    focusPOSSearch(false);
};

function renderPOSQuickCalcPreview(exprArg = null) {
    const previewEl = document.getElementById('pos-quick-calc-preview');
    if (!previewEl) return;

    const input = document.getElementById('pos-search-input');
    const expr = exprArg || parsePOSQuickExpression(input ? input.value : '');

    if (!expr.hasExpr) {
        previewEl.style.display = 'none';
        previewEl.classList.remove('is-error');
        previewEl.innerHTML = '';
        return;
    }

    const currency = (state.settings && state.settings.currency) || '$';
    let targetProduct = null;
    if (expr.searchQuery) {
        targetProduct = state.products.find(p => (p.sku || '').trim().toUpperCase() === expr.searchQuery.toUpperCase()) || null;
    }
    if (!targetProduct && posDisplayedProducts.length > 0) {
        const targetIdx = posSelectedCardIndex >= 0 && posSelectedCardIndex < posDisplayedProducts.length ? posSelectedCardIndex : 0;
        targetProduct = posDisplayedProducts[targetIdx];
    }

    if (!targetProduct) {
        previewEl.style.display = 'flex';
        previewEl.classList.add('is-error');
        previewEl.innerHTML = `<div class="pos-quick-calc-main"><strong>⚡ Carga rápida:</strong>&nbsp;Escribe el código o nombre del producto después de <code>*</code></div>`;
        return;
    }

    const res = resolvePOSQuickExpression(targetProduct, expr);
    if (!res) {
        previewEl.style.display = 'none';
        return;
    }

    const switchBtn = (targetProduct.isFractional && !expr.explicitMoney && !expr.explicitQty)
        ? `<button type="button" class="pos-quick-mode-btn" onclick="togglePOSQuickMode()">${res.mode === 'amount' ? 'Usar como Cantidad' : 'Usar como Dinero ($)'}</button>`
        : '';

    if (!res.valid) {
        previewEl.style.display = 'flex';
        previewEl.classList.add('is-error');
        previewEl.innerHTML = `
            <div class="pos-quick-calc-main">
                <strong>⚠ ${res.error}</strong>
            </div>
            <div class="pos-quick-calc-actions">${switchBtn}</div>
        `;
        return;
    }

    previewEl.style.display = 'flex';
    previewEl.classList.remove('is-error');
    const summaryText = res.mode === 'amount'
        ? `<strong>${currency}${res.totalAmount.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong> → <strong>${res.qty} un.</strong>`
        : `<strong>${res.qty} un.</strong> → <strong>${currency}${res.totalAmount.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>`;

    previewEl.innerHTML = `
        <div class="pos-quick-calc-main">
            <span>⚡</span>
            <span>${summaryText}</span>
            <span class="text-muted">de</span>
            <strong>${targetProduct.name}</strong>
            <span class="text-muted small">(${targetProduct.sku})</span>
        </div>
        <div class="pos-quick-calc-actions">
            ${switchBtn}
            <span><kbd class="shortcut-kbd">Enter</kbd> Agregar</span>
            <span><kbd class="shortcut-kbd">Ctrl+Enter</kbd> Agregar y Cobrar</span>
        </div>
    `;
}

function addDirectQuantityToCart(product, qty, unitPrice, goToCheckout = false) {
    if (!product || qty <= 0) return;
    if (productHasVariants(product)) {
        clearPOSSearch(false);
        window.openVariantPicker(product, qty, goToCheckout);
        return;
    }
    const maxStock = getPOSProductStock(product);
    const existing = state.cart.find(item => item.id === product.id);
    const currentQty = existing ? existing.quantity : 0;
    if ((currentQty + qty) > (maxStock + 0.0001)) {
        playScanSound('fail');
        alert(`No hay suficiente stock disponible de "${product.name}". Stock máximo: ${maxStock}`);
        focusPOSSearch(true);
        return;
    }

    if (existing) {
        existing.quantity = Math.round((existing.quantity + qty) * 10000) / 10000;
        existing.price = unitPrice;
    } else {
        state.cart.push({
            id: product.id,
            name: product.name,
            sku: product.sku,
            price: unitPrice,
            quantity: qty
        });
    }

    playScanSound('success');
    renderCart();
    clearPOSSearch(!goToCheckout);
    if (goToCheckout) {
        openCheckoutModal();
    }
}

function updatePOSCardHighlight() {
    const grid = document.getElementById('pos-products-grid');
    if (!grid) return;
    const cards = grid.querySelectorAll('.prod-card');
    cards.forEach((card, idx) => {
        if (idx === posSelectedCardIndex) {
            card.classList.add('keyboard-selected');
            card.scrollIntoView({ block: 'nearest', behavior: 'auto' });
        } else {
            card.classList.remove('keyboard-selected');
        }
    });
}

function movePOSCardSelection(delta) {
    if (!posDisplayedProducts || posDisplayedProducts.length === 0) return;
    if (posSelectedCardIndex < 0) {
        posSelectedCardIndex = delta > 0 ? 0 : posDisplayedProducts.length - 1;
    } else {
        posSelectedCardIndex = (posSelectedCardIndex + delta + posDisplayedProducts.length) % posDisplayedProducts.length;
    }
    updatePOSCardHighlight();
    renderPOSQuickCalcPreview();
}

function addSelectedPOSProductFromSearch(goToCheckout = false) {
    const input = document.getElementById('pos-search-input');
    const rawVal = input ? input.value.trim() : '';

    const expr = parsePOSQuickExpression(rawVal);

    // 1. Quick expression mode: "<monto o fraccion> * <codigo o producto>"
    if (expr.hasExpr) {
        let targetProduct = null;
        if (expr.searchQuery) {
            targetProduct = state.products.find(p => (p.sku || '').trim().toUpperCase() === expr.searchQuery.toUpperCase()) || null;
        }
        if (!targetProduct && posDisplayedProducts.length > 0) {
            const targetIdx = posSelectedCardIndex >= 0 && posSelectedCardIndex < posDisplayedProducts.length ? posSelectedCardIndex : 0;
            targetProduct = posDisplayedProducts[targetIdx];
        }
        if (!targetProduct) {
            playScanSound('warning');
            alert('No se encontró ningún producto coincidente después de "*".');
            focusPOSSearch(false);
            return;
        }

        const res = resolvePOSQuickExpression(targetProduct, expr);
        if (!res || !res.valid) {
            playScanSound('fail');
            alert((res && res.error) || 'No se pudo calcular la carga rápida.');
            focusPOSSearch(false);
            return;
        }

        addDirectQuantityToCart(targetProduct, res.qty, res.unitPrice, goToCheckout);
        return;
    }

    // 2. Exact SKU match anywhere in catalog adds immediately
    if (rawVal) {
        const exactProduct = state.products.find(p => (p.sku || '').trim().toUpperCase() === rawVal.toUpperCase());
        if (exactProduct) {
            if (getPOSProductStock(exactProduct) <= 0) {
                playScanSound('fail');
                alert(`El repuesto "${exactProduct.name}" no cuenta con stock disponible.`);
                focusPOSSearch(true);
                return;
            }
            addCartItem(exactProduct.id);
            if (!exactProduct.isFractional) {
                clearPOSSearch(!goToCheckout);
                if (goToCheckout) openCheckoutModal();
            }
            return;
        }
    }

    // 3. Otherwise add highlighted or first visible product when searching/navigating
    if (posDisplayedProducts.length === 0 || (!rawVal && posSelectedCardIndex < 0)) return;
    const targetIdx = posSelectedCardIndex >= 0 && posSelectedCardIndex < posDisplayedProducts.length ? posSelectedCardIndex : 0;
    const targetProduct = posDisplayedProducts[targetIdx];
    if (!targetProduct) return;

    if (getPOSProductStock(targetProduct) <= 0) {
        playScanSound('fail');
        alert(`El repuesto "${targetProduct.name}" no cuenta con stock disponible.`);
        focusPOSSearch(true);
        return;
    }

    addCartItem(targetProduct.id);
    if (!targetProduct.isFractional) {
        if (goToCheckout) {
            clearPOSSearch(false);
            openCheckoutModal();
        } else {
            focusPOSSearch(true);
        }
    }
}

// Debounce utility for input event performance optimization
function debounce(func, delay = 200) {
    let timeout;
    return (...args) => {
        clearTimeout(timeout);
        timeout = setTimeout(() => func(...args), delay);
    };
}

// Dynamic loader for SheetJS (XLSX) to optimize initial page weight
let xlsxLoadingPromise = null;
function ensureXLSX() {
    if (window.XLSX) {
        return Promise.resolve(window.XLSX);
    }
    if (xlsxLoadingPromise) {
        return xlsxLoadingPromise;
    }
    xlsxLoadingPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'xlsx.full.min.js';
        script.onload = () => {
            console.log("SheetJS (XLSX) cargado dinámicamente con éxito.");
            resolve(window.XLSX);
        };
        script.onerror = (err) => {
            xlsxLoadingPromise = null; // permitir reintento
            console.error("Error al cargar SheetJS (XLSX) dinámicamente:", err);
            reject(new Error("No se pudo cargar el módulo de Excel. Por favor, reintente."));
        };
        document.head.appendChild(script);
    });
    return xlsxLoadingPromise;
}

// Barcode scanner buffer
let barcodeBuffer = '';
let lastKeyTime = 0;

