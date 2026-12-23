/* ==========================================================================
   2. POINT OF SALE (POS) VIEW CONTROLLER
   ========================================================================== */
let activePOSCategory = '';

function renderPOS() {
    // Populate Customer Dropdown
    const select = document.getElementById('cart-customer-select');
    const custOptions = ['<option value="0">Consumidor Final</option>'];
    state.customers.forEach(c => {
        custOptions.push(`<option value="${c.id}">${c.name}</option>`);
    });
    select.innerHTML = custOptions.join('');

    // Populate Category Tabs
    const tabsContainer = document.getElementById('pos-category-tabs');
    // Extract unique categories
    const categories = ['Todas', ...(state.settings.categories || [])];

    let tabsHtml = '';
    categories.forEach(cat => {
        const displayCat = cat === 'Todas' ? '' : cat;
        const activeClass = activePOSCategory === displayCat ? 'active' : '';
        tabsHtml += `
            <button class="category-tab ${activeClass}" onclick="setPOSCategory('${displayCat}')">
                ${cat}
            </button>
        `;
    });
    tabsContainer.innerHTML = tabsHtml;

    renderPOSProductGrid();
    renderCart();
}

window.setPOSCategory = function (cat) {
    activePOSCategory = cat;
    posPage = 1; // Reset to page 1 on category change
    renderPOS();
};

function renderPOSProductGrid() {
    const rawSearchVal = document.getElementById('pos-search-input').value;
    const expr = parsePOSQuickExpression(rawSearchVal);
    const effectiveSearch = expr.hasExpr ? expr.searchQuery : rawSearchVal;
    const grid = document.getElementById('pos-products-grid');
    const priceListSelect = document.getElementById('cart-price-list-select');
    const priceKey = priceListSelect ? priceListSelect.value : 'price';
    const stockSourceSelect = document.getElementById('cart-stock-source-select');
    const stockSource = stockSourceSelect ? stockSourceSelect.value : (priceKey === 'priceWholesale' ? 'wholesale' : 'local');

    // Filter and rank catalog products (multi-word, accent-insensitive, SKU/name/category + in-stock boost)
    const filtered = filterAndRankProducts(state.products, effectiveSearch, {
        category: activePOSCategory,
        stockSource
    });

    // Pagination slice to keep DOM footprint extremely low for old devices
    const totalItems = filtered.length;
    const totalPages = Math.ceil(totalItems / posItemsPerPage) || 1;
    if (posPage > totalPages) posPage = totalPages;
    
    const startIdx = (posPage - 1) * posItemsPerPage;
    const endIdx = startIdx + posItemsPerPage;
    const pageItems = filtered.slice(startIdx, endIdx);
    posDisplayedProducts = pageItems;

    if ((effectiveSearch.trim() || expr.hasExpr) && pageItems.length > 0) {
        const firstInStockIdx = pageItems.findIndex(p => getPOSProductStock(p) > 0);
        posSelectedCardIndex = firstInStockIdx >= 0 ? firstInStockIdx : 0;
    } else {
        posSelectedCardIndex = -1;
    }

    const posPagination = document.getElementById('pos-pagination');

    if (pageItems.length === 0) {
        const switchAllBtn = (activePOSCategory && effectiveSearch.trim())
            ? `<button type="button" class="btn btn-secondary btn-sm" style="margin-top: 10px;" onclick="setPOSCategory('')">Buscar en Todas las categorías</button>`
            : '';
        grid.innerHTML = `
            <div class="empty-state-small" style="grid-column: 1 / -1;">
                <i data-lucide="package-x" style="width: 48px; height: 48px; opacity: 0.3;"></i>
                <p>No se encontraron repuestos o herramientas.</p>
                ${switchAllBtn}
            </div>
        `;
        if (posPagination) posPagination.style.display = 'none';
    } else {
        let cardsHtml = '';
        pageItems.forEach(p => {
            cardsHtml += createPOSProductCard(p, state.settings.currency, priceKey, stockSource);
        });
        grid.innerHTML = cardsHtml;
        updatePOSCardHighlight();
        
        // Render pagination controls
        if (posPagination) {
            if (totalItems <= posItemsPerPage) {
                posPagination.style.display = 'none';
            } else {
                posPagination.style.display = 'flex';
                posPagination.innerHTML = `
                    <span>Mostrando registros ${startIdx + 1}-${Math.min(endIdx, totalItems)} de ${totalItems}</span>
                    <div class="flex-align-center" style="gap: 8px;">
                        <button class="btn btn-secondary btn-icon-only" onclick="changePOSPage(-1)" ${posPage === 1 ? 'disabled' : ''}><i data-lucide="chevron-left" style="width:14px; height:14px;"></i></button>
                        <span>Pág. ${posPage} de ${totalPages}</span>
                        <button class="btn btn-secondary btn-icon-only" onclick="changePOSPage(1)" ${posPage === totalPages ? 'disabled' : ''}><i data-lucide="chevron-right" style="width:14px; height:14px;"></i></button>
                    </div>
                `;
            }
        }
    }

    renderPOSQuickCalcPreview(expr);
    if (window.lucide) lucide.createIcons();
}

window.changePOSPage = function(delta) {
    posPage += delta;
    renderPOSProductGrid();
};

// Active fractional sale modal state
let activeFractionalContext = null;

window.openFractionalModal = function(product, existingCartItem = null, isEditing = false) {
    if (!product) return;

    const priceListSelect = document.getElementById('cart-price-list-select');
    const priceKey = priceListSelect ? priceListSelect.value : 'price';
    let unitPrice = product.price;
    if (priceKey === 'priceWholesale') {
        unitPrice = parseFloat(product.priceWholesale) || product.price;
    }

    const stockSourceSelect = document.getElementById('cart-stock-source-select');
    const stockSource = stockSourceSelect ? stockSourceSelect.value : 'local';
    const maxStock = product.isCombo 
        ? window.getComboStock(product, stockSource) 
        : (stockSource === 'wholesale' ? (product.stockWholesale || 0) : product.stock);

    const currency = (state.settings && state.settings.currency) || '$';

    activeFractionalContext = {
        product,
        existingCartItem,
        isEditing,
        unitPrice,
        maxStock,
        currency,
        mode: 'amount',
        calculatedQty: 0,
        calculatedTotal: 0
    };

    // Update header info
    document.getElementById('fractional-modal-product-name').textContent = product.name;
    document.getElementById('fractional-modal-product-sku').textContent = `SKU: ${product.sku} | ${product.category || 'General'}`;
    document.getElementById('fractional-modal-unit-price').textContent = `${currency}${unitPrice.toFixed(2)}`;
    document.getElementById('fractional-modal-stock-disp').textContent = `${maxStock}`;

    const confirmBtnText = document.getElementById('fractional-confirm-btn-text');
    if (confirmBtnText) {
        confirmBtnText.textContent = isEditing ? 'Actualizar en Carrito' : 'Agregar al Carrito';
    }

    // Default mode: amount
    window.setFractionalMode('amount');

    // Pre-populate if editing
    if (isEditing && existingCartItem) {
        const initialAmount = Math.round(existingCartItem.quantity * unitPrice * 100) / 100;
        document.getElementById('fractional-input-amount').value = initialAmount > 0 ? initialAmount : '';
        document.getElementById('fractional-input-qty').value = existingCartItem.quantity;
        window.recalcFractional();
    } else {
        document.getElementById('fractional-input-amount').value = '';
        document.getElementById('fractional-input-qty').value = '';
        window.recalcFractional();
    }

    openModal('modal-fractional-qty');

    // Auto focus the amount input
    setTimeout(() => {
        const input = document.getElementById('fractional-input-amount');
        if (input) input.focus();
    }, 150);
};

window.setFractionalMode = function(mode) {
    if (!activeFractionalContext) return;
    activeFractionalContext.mode = mode;

    const amountBtn = document.getElementById('fractional-mode-amount-btn');
    const qtyBtn = document.getElementById('fractional-mode-qty-btn');
    const amountPanel = document.getElementById('fractional-panel-amount');
    const qtyPanel = document.getElementById('fractional-panel-qty');

    if (mode === 'amount') {
        if (amountBtn) amountBtn.classList.add('active');
        if (qtyBtn) qtyBtn.classList.remove('active');
        if (amountPanel) amountPanel.style.display = 'block';
        if (qtyPanel) qtyPanel.style.display = 'none';

        if (activeFractionalContext.calculatedQty > 0) {
            const amt = Math.round(activeFractionalContext.calculatedQty * activeFractionalContext.unitPrice * 100) / 100;
            document.getElementById('fractional-input-amount').value = amt > 0 ? amt : '';
        }
        setTimeout(() => {
            const input = document.getElementById('fractional-input-amount');
            if (input) input.focus();
        }, 50);
    } else {
        if (qtyBtn) qtyBtn.classList.add('active');
        if (amountBtn) amountBtn.classList.remove('active');
        if (qtyPanel) qtyPanel.style.display = 'block';
        if (amountPanel) amountPanel.style.display = 'none';

        if (activeFractionalContext.calculatedQty > 0) {
            document.getElementById('fractional-input-qty').value = activeFractionalContext.calculatedQty;
        }
        setTimeout(() => {
            const input = document.getElementById('fractional-input-qty');
            if (input) input.focus();
        }, 50);
    }

    window.recalcFractional();
};

window.setFractionalAmount = function(amount) {
    const input = document.getElementById('fractional-input-amount');
    if (!input) return;
    input.value = amount;
    window.recalcFractional();
};

window.setFractionalQty = function(qty) {
    const input = document.getElementById('fractional-input-qty');
    if (!input) return;
    input.value = qty;
    window.recalcFractional();
};

window.recalcFractional = function() {
    if (!activeFractionalContext) return;

    const { unitPrice, maxStock, currency, mode, isEditing, existingCartItem } = activeFractionalContext;
    let qty = 0;
    let total = 0;

    if (mode === 'amount') {
        const amountVal = parseFloat(document.getElementById('fractional-input-amount').value) || 0;
        if (amountVal > 0 && unitPrice > 0) {
            qty = Math.round((amountVal / unitPrice) * 10000) / 10000;
            total = amountVal;
        }
    } else {
        const qtyVal = parseFloat(document.getElementById('fractional-input-qty').value) || 0;
        if (qtyVal > 0) {
            qty = qtyVal;
            total = Math.round((qty * unitPrice) * 100) / 100;
        }
    }

    activeFractionalContext.calculatedQty = qty;
    activeFractionalContext.calculatedTotal = total;

    // Update UI elements
    const calcQtyEl = document.getElementById('fractional-calc-qty');
    const calcTotalEl = document.getElementById('fractional-calc-total');
    const warningEl = document.getElementById('fractional-calc-warning');
    const confirmBtn = document.getElementById('fractional-confirm-btn');
    const confirmCheckoutBtn = document.getElementById('fractional-confirm-checkout-btn');

    if (calcQtyEl) calcQtyEl.textContent = qty > 0 ? qty.toString() : '0.000';
    if (calcTotalEl) calcTotalEl.textContent = `${currency}${total.toFixed(2)}`;

    // Validate available stock
    const currentInCart = (!isEditing && existingCartItem) ? existingCartItem.quantity : 0;
    const totalDemanded = currentInCart + qty;
    const exceedsStock = qty > 0 && totalDemanded > maxStock;

    if (warningEl) {
        if (exceedsStock) {
            warningEl.style.display = 'block';
            warningEl.textContent = `⚠️ Supera el stock disponible (Máximo restante: ${Math.max(0, Math.round((maxStock - currentInCart) * 1000) / 1000)}).`;
        } else {
            warningEl.style.display = 'none';
        }
    }

    const isDisabled = qty <= 0 || exceedsStock;
    if (confirmBtn) confirmBtn.disabled = isDisabled;
    if (confirmCheckoutBtn) confirmCheckoutBtn.disabled = isDisabled;
};

window.confirmFractionalSale = function(goToCheckout = false) {
    if (!activeFractionalContext) return;

    const { product, existingCartItem, isEditing, unitPrice, maxStock, calculatedQty } = activeFractionalContext;

    if (calculatedQty <= 0) {
        alert("Por favor, ingrese un importe o cantidad válida mayor a 0.");
        return;
    }

    const currentInCart = (!isEditing && existingCartItem) ? existingCartItem.quantity : 0;
    if (currentInCart + calculatedQty > maxStock) {
        playScanSound('fail');
        alert(`No hay suficiente stock disponible. Stock máximo: ${maxStock}`);
        return;
    }

    if (isEditing && existingCartItem) {
        existingCartItem.quantity = calculatedQty;
        existingCartItem.price = unitPrice;
    } else if (existingCartItem) {
        existingCartItem.quantity = Math.round((existingCartItem.quantity + calculatedQty) * 10000) / 10000;
        existingCartItem.price = unitPrice;
    } else {
        state.cart.push({
            id: product.id,
            name: product.name,
            sku: product.sku,
            price: unitPrice,
            quantity: calculatedQty
        });
    }

    playScanSound('success');
    closeModal('modal-fractional-qty', !goToCheckout);
    renderCart();
    if (goToCheckout) {
        openCheckoutModal();
    }
};

// Shopping Cart Actions
window.addCartItem = function(prodId, shouldRender = true, variantId = null, qty = 1) {
    const product = state.products.find(p => p.id === prodId);
    if (!product) return false;

    // Producto con talles/colores: primero hay que elegir la combinación
    const hasVariants = productHasVariants(product);
    if (hasVariants && !variantId) {
        window.openVariantPicker(product, qty);
        return false;
    }
    const variant = hasVariants ? findProductVariant(product, variantId) : null;
    if (hasVariants && !variant) return false;
    const lineKey = variant ? `${product.id}::${variant.id}` : product.id;

    // Check stock availability
    const existingInCart = state.cart.find(item => getCartItemKey(item) === lineKey);
    const cartQty = existingInCart ? existingInCart.quantity : 0;

    const stockSource = getPOSStockSource();
    const maxStockAvailable = variant
        ? getCartLineMaxStock(product, variant.id)
        : (product.isCombo
            ? window.getComboStock(product, stockSource)
            : (stockSource === 'wholesale' ? (product.stockWholesale || 0) : product.stock));

    const addQtyRequested = variant ? Math.max(1, Math.round(qty)) : 1;
    const exceeds = variant ? (cartQty + addQtyRequested > maxStockAvailable) : (cartQty >= maxStockAvailable);
    if (exceeds) {
        playScanSound('fail');
        alert(`No hay más stock disponible de "${product.name}${variant ? ` (${getVariantLabel(variant)})` : ''}".`);
        return false;
    }

    // Modal interactivo para producto fraccionable (por importe $ o por cantidad)
    if (product.isFractional) {
        window.openFractionalModal(product, existingInCart, false);
        return false;
    }

    const priceListSelect = document.getElementById('cart-price-list-select');
    const priceKey = priceListSelect ? priceListSelect.value : 'price';
    let itemPrice = product.price;
    if (priceKey === 'priceWholesale') {
        itemPrice = parseFloat(product.priceWholesale) || product.price;
    }

    let addedQty = addQtyRequested;

    if (existingInCart) {
        existingInCart.quantity = Math.round((existingInCart.quantity + addedQty) * 1000) / 1000;
        existingInCart.price = itemPrice;
    } else {
        const line = {
            id: product.id,
            name: variant ? `${product.name} (${getVariantLabel(variant)})` : product.name,
            sku: product.sku,
            price: itemPrice,
            quantity: addedQty
        };
        if (variant) {
            line.key = lineKey;
            line.variantId = variant.id;
            line.variantLabel = getVariantLabel(variant);
            line.size = variant.size || '';
            line.color = variant.color || '';
        }
        state.cart.push(line);
    }

    playScanSound('success');
    if (shouldRender) {
        renderCart();
    }
    return true;
};

window.changeCartPriceList = function() {
    const priceListSelect = document.getElementById('cart-price-list-select');
    if (!priceListSelect) return;
    const priceKey = priceListSelect.value;

    state.cart.forEach(item => {
        const product = state.products.find(p => p.id === item.id);
        if (product) {
            if (priceKey === 'priceWholesale') {
                item.price = parseFloat(product.priceWholesale) || product.price;
            } else {
                item.price = product.price;
            }
        }
    });

    renderCart();
    renderPOSProductGrid();
};

window.modifyCartItemQty = function (lineKey, delta) {
    const cartItem = state.cart.find(item => getCartItemKey(item) === lineKey);
    if (!cartItem) return;

    const product = state.products.find(p => p.id === cartItem.id);
    if (!product) return;

    const stockSource = getPOSStockSource();
    const maxStockAvailable = cartItem.variantId
        ? getCartLineMaxStock(product, cartItem.variantId)
        : (product.isCombo
            ? window.getComboStock(product, stockSource)
            : (stockSource === 'wholesale' ? (product.stockWholesale || 0) : product.stock));

    const step = product.isFractional ? (cartItem.quantity < 1 ? 0.25 : 1) : 1;
    const appliedDelta = delta > 0 ? step : -step;

    if (appliedDelta > 0 && cartItem.quantity + appliedDelta > maxStockAvailable) {
        playScanSound('fail');
        alert("Stock máximo alcanzado.");
        return;
    }

    cartItem.quantity = Math.round((cartItem.quantity + appliedDelta) * 10000) / 10000;
    if (cartItem.quantity <= 0) {
        state.cart = state.cart.filter(item => getCartItemKey(item) !== lineKey);
    }

    renderCart();
};

window.promptCartItemQty = function(lineKey) {
    const cartItem = state.cart.find(item => getCartItemKey(item) === lineKey);
    if (!cartItem) return;

    const product = state.products.find(p => p.id === cartItem.id);
    if (!product) return;

    if (product.isFractional) {
        window.openFractionalModal(product, cartItem, true);
        return;
    }

    const defaultValue = cartItem.quantity;
    const qtyInput = prompt(`Ingrese la cantidad para "${cartItem.name || product.name}":`, defaultValue);
    if (qtyInput === null) return; // cancelado

    const parsedQty = parseFloat(qtyInput);
    if (isNaN(parsedQty) || parsedQty <= 0) {
        alert("Por favor ingrese una cantidad válida mayor a 0.");
        return;
    }

    const stockSource = getPOSStockSource();
    const maxStockAvailable = cartItem.variantId
        ? getCartLineMaxStock(product, cartItem.variantId)
        : (product.isCombo
            ? window.getComboStock(product, stockSource)
            : (stockSource === 'wholesale' ? (product.stockWholesale || 0) : product.stock));

    if (parsedQty > maxStockAvailable) {
        playScanSound('fail');
        alert(`No hay suficiente stock disponible. Stock máximo: ${maxStockAvailable}`);
        return;
    }

    cartItem.quantity = product.isFractional ? parsedQty : Math.round(parsedQty);
    renderCart();
};

function clearCart() {
    if (state.cart.length > 0) {
        state.cart = [];
        // Clear active discount
        cartDiscount = { type: 'amount', value: 0 };
        renderCart();
    }
}

// Calculate totals & update UI
let cartDiscount = { type: 'amount', value: 0 };

function roundSaleAmount(val) {
    return Math.round((Number(val) || 0) * 100) / 100;
}

function calculateCartTotals() {
    const subtotal = roundSaleAmount(
        state.cart.reduce((sum, item) => sum + roundSaleAmount((Number(item.price) || 0) * (Number(item.quantity) || 0)), 0)
    );
    let discountAmt = 0;
    if (cartDiscount.type === 'amount') {
        discountAmt = Number(cartDiscount.value) || 0;
    } else {
        discountAmt = subtotal * ((Number(cartDiscount.value) || 0) / 100);
    }
    discountAmt = roundSaleAmount(Math.min(Math.max(0, discountAmt), subtotal));
    const taxableAmount = roundSaleAmount(Math.max(0, subtotal - discountAmt));
    const taxRate = (parseFloat(state.settings && state.settings.storeTax) || 0) / 100;
    const tax = roundSaleAmount(taxableAmount * taxRate);
    const total = roundSaleAmount(taxableAmount + tax);
    return { subtotal, discountAmt, taxableAmount, taxRate, tax, total };
}

function renderCart() {
    const list = document.getElementById('cart-items-list');

    if (state.cart.length === 0) {
        list.innerHTML = `
            <div class="cart-empty-state">
                <i data-lucide="shopping-bag" class="cart-empty-icon"></i>
                <p>El carrito está vacío</p>
                <span class="text-muted small">Haz clic en los repuestos del catálogo para agregarlos</span>
            </div>
        `;
        document.getElementById('cart-summary-subtotal').textContent = "$0.00";
        document.getElementById('cart-summary-discount').textContent = "-$0.00";
        document.getElementById('cart-summary-tax').textContent = "$0.00";
        document.getElementById('cart-summary-total').textContent = "$0.00";
        document.getElementById('cart-checkout-btn').disabled = true;

        if (window.lucide) lucide.createIcons();
        return;
    }

    let itemsHtml = '';
    state.cart.forEach(item => {
        const lineKey = getCartItemKey(item);
        itemsHtml += `
            <div class="cart-item">
                <div>
                    <div class="cart-item-name">${item.name}</div>
                    <div class="cart-item-sku">SKU: ${item.sku} | ${state.settings.currency}${item.price.toFixed(2)}</div>
                </div>
                <div class="cart-item-qty">
                    <button class="qty-btn" onclick="modifyCartItemQty('${lineKey}', -1)">-</button>
                    <span class="qty-val" style="min-width: 24px; width: auto; padding: 0 4px; cursor: pointer;" title="Haga clic para editar cantidad" onclick="promptCartItemQty('${lineKey}')">${item.quantity}</span>
                    <button class="qty-btn" onclick="modifyCartItemQty('${lineKey}', 1)">+</button>
                </div>
                <div class="cart-item-price">
                    ${state.settings.currency}${roundSaleAmount(item.price * item.quantity).toFixed(2)}
                </div>
            </div>
        `;
    });
    list.innerHTML = itemsHtml;

    // Totals Math
    const { subtotal, discountAmt, tax, total } = calculateCartTotals();

    // Set summary elements
    document.getElementById('cart-summary-subtotal').textContent = `${state.settings.currency}${subtotal.toFixed(2)}`;
    document.getElementById('cart-summary-discount').textContent = `-${state.settings.currency}${discountAmt.toFixed(2)}`;
    document.getElementById('cart-summary-tax-label').textContent = `Impuesto (${state.settings.storeTax}%):`;
    document.getElementById('cart-summary-tax').textContent = `${state.settings.currency}${tax.toFixed(2)}`;
    document.getElementById('cart-summary-total').textContent = `${state.settings.currency}${total.toFixed(2)}`;
    document.getElementById('cart-checkout-btn').disabled = false;
}

function applyCartDiscount() {
    const type = document.getElementById('discount-type').value;
    const value = parseFloat(document.getElementById('discount-value').value) || 0;

    if (value < 0) {
        alert("El valor del descuento no puede ser menor a 0.");
        return;
    }

    cartDiscount = { type, value };
    closeModal('modal-discount');
    renderCart();
}

// Checkout Modal trigger
let checkoutTotalVal = 0;

function openCheckoutModal() {
    // Calculate total from cart
    const { total } = calculateCartTotals();
    checkoutTotalVal = total;

    document.getElementById('checkout-total-display').textContent = `${state.settings.currency}${checkoutTotalVal.toFixed(2)}`;
    if (typeof prepararCobroFiscal === 'function') prepararCobroFiscal();
    if (typeof mpCargarEstado === 'function') {
        mpCargarEstado().then(() => {
            const active = document.querySelector('#checkout-method-selector .method-btn.active');
            actualizarAvisoQrMp(!!active && active.dataset.method === 'mercadopago');
        });
    }

    // Render Quick Cash buttons (exact + rounding bills in cash)
    const quickContainer = document.getElementById('quick-cash-container');
    const exactOption = checkoutTotalVal;
    const ceilInt = Math.ceil(checkoutTotalVal);
    const options = [
        exactOption,
        Math.ceil(ceilInt / 100) * 100, // round next 100
        Math.ceil(ceilInt / 500) * 500, // round next 500
        Math.ceil(ceilInt / 1000) * 1000 // round next 1000
    ];
    // Remove duplicates
    const uniqueOptions = [...new Set(options)].sort((a, b) => a - b);

    let cashBtns = '';
    uniqueOptions.forEach(opt => {
        const isExact = Math.abs(opt - exactOption) < 0.005;
        const formattedOpt = Number.isInteger(opt) ? opt : opt.toFixed(2);
        const label = isExact
            ? `Exacto ${state.settings.currency}${formattedOpt} [Alt+E]`
            : `${state.settings.currency}${formattedOpt}`;
        cashBtns += `
            <button class="quick-cash-btn" data-amount="${opt}">
                ${label}
            </button>
        `;
    });
    quickContainer.innerHTML = cashBtns;

    // Reset default payment method to cash
    document.querySelectorAll('.method-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelector('[data-method="cash"]').classList.add('active');
    document.getElementById('checkout-cash-inputs').style.display = 'block';
    const mixedInputs = document.getElementById('checkout-mixed-inputs');
    if (mixedInputs) mixedInputs.style.display = 'none';
    initMixedPaymentRows();
    const creditInfo = document.getElementById('checkout-credit-info');
    if (creditInfo) creditInfo.style.display = 'none';
    const digitalInfo = document.getElementById('checkout-digital-info');
    if (digitalInfo) digitalInfo.style.display = 'none';
    const surchargeNote = document.getElementById('checkout-card-surcharge-note');
    if (surchargeNote) surchargeNote.style.display = 'none';

    openModal('modal-checkout');
}

function calculateChange() {
    const receivedInput = document.getElementById('checkout-cash-received');
    const received = parseFloat(receivedInput.value) || 0;
    const confirmBtn = document.getElementById('checkout-confirm-btn');

    const change = roundSaleAmount(received - checkoutTotalVal);

    const changeDisplay = document.getElementById('checkout-change-display');
    changeDisplay.textContent = `${state.settings.currency}${Math.max(0, change).toFixed(2)}`;

    if (change >= -0.009) { // allow fractional rounding
        confirmBtn.disabled = false;
        changeDisplay.className = "change-value text-success";
    } else {
        confirmBtn.disabled = true;
        changeDisplay.className = "change-value text-danger";
    }
}

function updateCreditCheckoutValidation(requiredAmount = checkoutTotalVal) {
    const selectedCustomerId = document.getElementById('cart-customer-select').value;
    const confirmBtn = document.getElementById('checkout-confirm-btn');
    const container = document.getElementById('checkout-credit-info');
    const titleEl = document.getElementById('checkout-credit-status-title');
    const descEl = document.getElementById('checkout-credit-status-desc');
    let isValid = false;

    if (selectedCustomerId === "0") {
        confirmBtn.disabled = true;
        if (container) {
            container.style.background = 'rgba(245, 158, 11, 0.1)';
            container.style.borderColor = 'rgba(245, 158, 11, 0.3)';
        }
        if (titleEl) {
            titleEl.textContent = "Selección de Cliente Requerida";
            titleEl.parentElement.style.color = 'var(--amber)';
        }
        if (descEl) descEl.textContent = "Para vender a Cuenta Corriente debe seleccionar un cliente registrado en el carrito de compras (no se permite Consumidor Final).";
    } else {
        const customer = state.customers.find(c => c.id === selectedCustomerId);
        if (customer && customer.hasCreditAccount === false) {
            confirmBtn.disabled = true;
            if (container) {
                container.style.background = 'rgba(239, 68, 68, 0.1)';
                container.style.borderColor = 'rgba(239, 68, 68, 0.3)';
            }
            if (titleEl) {
                titleEl.textContent = "Cuenta Corriente Deshabilitada";
                titleEl.parentElement.style.color = 'var(--danger)';
            }
            if (descEl) descEl.textContent = `El cliente ${customer.name} no tiene habilitada la opción de compras a Cuenta Corriente. Puede activarla en el CRM.`;
        } else if (customer && customer.creditLimit > 0 && (((customer.deuda || 0) + requiredAmount) > customer.creditLimit)) {
            confirmBtn.disabled = true;
            if (container) {
                container.style.background = 'rgba(239, 68, 68, 0.1)';
                container.style.borderColor = 'rgba(239, 68, 68, 0.3)';
            }
            if (titleEl) {
                titleEl.textContent = "Límite de Crédito Excedido";
                titleEl.parentElement.style.color = 'var(--danger)';
            }
            if (descEl) descEl.textContent = `El monto a Cuenta Corriente (${state.settings.currency}${requiredAmount.toFixed(2)}) superará el límite de crédito para ${customer.name} (Límite: ${state.settings.currency}${customer.creditLimit.toFixed(2)}, Deuda actual: ${state.settings.currency}${(customer.deuda || 0).toFixed(2)}).`;
        } else {
            isValid = true;
            confirmBtn.disabled = false;
            if (container) {
                container.style.background = 'rgba(16, 185, 129, 0.1)';
                container.style.borderColor = 'rgba(16, 185, 129, 0.3)';
            }
            if (titleEl) {
                titleEl.textContent = "Venta a Cuenta Corriente (Apto)";
                titleEl.parentElement.style.color = 'var(--success)';
            }
            const currentDebt = customer ? (customer.deuda || 0) : 0;
            if (descEl) {
                if (currentDebt < 0) {
                    descEl.textContent = `✨ El cliente ${customer ? customer.name : ''} posee ${state.settings.currency}${Math.abs(currentDebt).toFixed(2)} a favor. Se consumirá este saldo en la compra.`;
                } else if (currentDebt > 0) {
                    descEl.textContent = `El importe a Cta. Cte. (${state.settings.currency}${requiredAmount.toFixed(2)}) se sumará a la deuda actual (${state.settings.currency}${currentDebt.toFixed(2)}) de ${customer ? customer.name : 'cliente'}.`;
                } else {
                    descEl.textContent = `El importe (${state.settings.currency}${requiredAmount.toFixed(2)}) se cargará como deuda a la ficha de ${customer ? customer.name : 'cliente'}.`;
                }
            }
        }
    }
    return isValid;
}

const MIXED_PAYMENT_OPTIONS = [
    { value: 'cash', label: 'Efectivo' },
    { value: 'transfer', label: 'Transferencia Bancaria' },
    { value: 'mercadopago', label: 'Mercado Pago' },
    { value: 'card', label: 'Tarjeta Crédito/Débito' },
    { value: 'credit', label: 'Cuenta Corriente' }
];

function createMixedPaymentRowElement(method = 'cash', amountStr = '', isManual = false, canRemove = false) {
    const row = document.createElement('div');
    row.className = 'mixed-payment-row';
    if (isManual) row.dataset.manual = 'true';

    const select = document.createElement('select');
    select.className = 'mixed-method-select';
    select.setAttribute('aria-label', 'Medio de pago');
    MIXED_PAYMENT_OPTIONS.forEach(opt => {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt.label;
        if (opt.value === method) o.selected = true;
        select.appendChild(o);
    });

    const input = document.createElement('input');
    input.type = 'number';
    input.className = 'mixed-amount-input';
    input.placeholder = '0.00';
    input.min = '0';
    input.step = '0.01';
    if (amountStr !== '') input.value = amountStr;

    const restBtn = document.createElement('button');
    restBtn.type = 'button';
    restBtn.className = 'btn btn-secondary mixed-fill-rest-btn';
    restBtn.textContent = 'Resto';
    restBtn.title = 'Completar con el monto restante';

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn btn-secondary btn-icon-only mixed-remove-btn';
    removeBtn.title = 'Quitar medio de pago';
    removeBtn.innerHTML = '<i data-lucide="trash-2" style="width: 14px; height: 14px;"></i>';
    if (!canRemove) {
        removeBtn.disabled = true;
        removeBtn.style.opacity = '0.35';
        removeBtn.style.cursor = 'not-allowed';
    }

    select.addEventListener('change', () => {
        recalculateMixedPayments();
    });

    input.addEventListener('input', () => {
        row.dataset.manual = 'true';
        const rows = Array.from(document.querySelectorAll('#checkout-mixed-rows .mixed-payment-row'));
        if (rows.length === 2 && rows[0] === row && rows[1].dataset.manual !== 'true') {
            const firstVal = parseFloat(input.value);
            const secondInput = rows[1].querySelector('.mixed-amount-input');
            if (secondInput) {
                if (input.value.trim() === '' || isNaN(firstVal)) {
                    secondInput.value = '';
                } else {
                    const remaining = Math.max(0, Math.round((checkoutTotalVal - firstVal) * 100) / 100);
                    secondInput.value = remaining.toFixed(2);
                }
            }
        }
        recalculateMixedPayments();
    });

    restBtn.addEventListener('click', () => {
        const rows = Array.from(document.querySelectorAll('#checkout-mixed-rows .mixed-payment-row'));
        let othersSum = 0;
        rows.forEach(r => {
            if (r !== row) {
                othersSum += parseFloat(r.querySelector('.mixed-amount-input').value) || 0;
            }
        });
        const rest = Math.max(0, Math.round((checkoutTotalVal - othersSum) * 100) / 100);
        input.value = rest.toFixed(2);
        row.dataset.manual = 'true';
        recalculateMixedPayments();
        input.focus();
    });

    removeBtn.addEventListener('click', () => {
        const rows = document.querySelectorAll('#checkout-mixed-rows .mixed-payment-row');
        if (rows.length <= 2) return;
        row.remove();
        refreshMixedRowRemoveButtons();
        recalculateMixedPayments();
    });

    row.appendChild(select);
    row.appendChild(input);
    row.appendChild(restBtn);
    row.appendChild(removeBtn);
    return row;
}

function refreshMixedRowRemoveButtons() {
    const rows = Array.from(document.querySelectorAll('#checkout-mixed-rows .mixed-payment-row'));
    const canRemove = rows.length > 2;
    rows.forEach(r => {
        const btn = r.querySelector('.mixed-remove-btn');
        if (!btn) return;
        btn.disabled = !canRemove;
        btn.style.opacity = canRemove ? '1' : '0.35';
        btn.style.cursor = canRemove ? 'pointer' : 'not-allowed';
    });
}

function initMixedPaymentRows() {
    const container = document.getElementById('checkout-mixed-rows');
    if (!container) return;
    container.innerHTML = '';
    container.appendChild(createMixedPaymentRowElement('cash', '', false, false));
    container.appendChild(createMixedPaymentRowElement('transfer', '', false, false));

    const cashHelperInput = document.getElementById('checkout-mixed-cash-received');
    if (cashHelperInput) cashHelperInput.value = '';
    const cashChangeEl = document.getElementById('checkout-mixed-change-display');
    if (cashChangeEl) cashChangeEl.textContent = `${(state.settings && state.settings.currency) || '$'}0.00`;

    if (window.lucide) lucide.createIcons();
    recalculateMixedPayments();
}

function addMixedPaymentRow() {
    const container = document.getElementById('checkout-mixed-rows');
    if (!container) return;
    const existingRows = Array.from(container.querySelectorAll('.mixed-payment-row'));
    const usedMethods = new Set(existingRows.map(r => r.querySelector('.mixed-method-select').value));
    const nextOpt = MIXED_PAYMENT_OPTIONS.find(o => !usedMethods.has(o.value)) || MIXED_PAYMENT_OPTIONS[0];

    let assigned = 0;
    existingRows.forEach(r => {
        assigned += parseFloat(r.querySelector('.mixed-amount-input').value) || 0;
    });
    const remaining = Math.max(0, Math.round((checkoutTotalVal - assigned) * 100) / 100);
    const amountStr = remaining > 0 ? remaining.toFixed(2) : '';

    const newRow = createMixedPaymentRowElement(nextOpt.value, amountStr, remaining > 0, true);
    container.appendChild(newRow);
    refreshMixedRowRemoveButtons();
    if (window.lucide) lucide.createIcons();
    recalculateMixedPayments();
    const inp = newRow.querySelector('.mixed-amount-input');
    if (inp) {
        inp.focus();
        inp.select();
    }
}

function splitMixedHalfAndHalf() {
    const container = document.getElementById('checkout-mixed-rows');
    if (!container) return;
    const rows = Array.from(container.querySelectorAll('.mixed-payment-row'));
    const method1 = rows[0] ? rows[0].querySelector('.mixed-method-select').value : 'cash';
    const method2 = rows[1] ? rows[1].querySelector('.mixed-method-select').value : 'transfer';

    const half = Math.round((checkoutTotalVal / 2) * 100) / 100;
    const rest = Math.round((checkoutTotalVal - half) * 100) / 100;

    container.innerHTML = '';
    container.appendChild(createMixedPaymentRowElement(method1, half.toFixed(2), true, false));
    container.appendChild(createMixedPaymentRowElement(method2, rest.toFixed(2), true, false));

    if (window.lucide) lucide.createIcons();
    recalculateMixedPayments();
}

function getRawMixedPaymentRows() {
    const rows = Array.from(document.querySelectorAll('#checkout-mixed-rows .mixed-payment-row'));
    return rows.map(r => ({
        method: r.querySelector('.mixed-method-select').value,
        amount: Math.round((parseFloat(r.querySelector('.mixed-amount-input').value) || 0) * 100) / 100
    }));
}

function getNormalizedMixedPayments(targetTotal) {
    const raw = getRawMixedPaymentRows().filter(p => p.amount > 0);
    const mergedMap = new Map();
    raw.forEach(p => {
        mergedMap.set(p.method, Math.round(((mergedMap.get(p.method) || 0) + p.amount) * 100) / 100);
    });
    const list = Array.from(mergedMap.entries()).map(([method, amount]) => ({ method, amount }));
    if (list.length > 0) {
        const sum = list.reduce((acc, p) => acc + p.amount, 0);
        const diff = Math.round((targetTotal - sum) * 100) / 100;
        if (Math.abs(diff) > 0 && Math.abs(diff) <= 0.01) {
            let maxIdx = 0;
            list.forEach((p, idx) => {
                if (p.amount > list[maxIdx].amount) maxIdx = idx;
            });
            list[maxIdx].amount = Math.round((list[maxIdx].amount + diff) * 100) / 100;
        }
    }
    return list;
}

function recalculateMixedPayments() {
    const activeBtn = document.querySelector('#checkout-method-selector .method-btn.active');
    if (!activeBtn || activeBtn.dataset.method !== 'mixed') return;

    const currency = (state.settings && state.settings.currency) || '$';
    const rawRows = getRawMixedPaymentRows();
    const assigned = Math.round(rawRows.reduce((sum, r) => sum + r.amount, 0) * 100) / 100;
    const diff = Math.round((checkoutTotalVal - assigned) * 100) / 100;

    const assignedEl = document.getElementById('checkout-mixed-assigned');
    const statusEl = document.getElementById('checkout-mixed-status');
    const confirmBtn = document.getElementById('checkout-confirm-btn');

    if (assignedEl) assignedEl.textContent = `${currency}${assigned.toFixed(2)}`;

    let amountsValid = false;
    if (Math.abs(diff) <= 0.01 && (checkoutTotalVal === 0 || assigned > 0)) {
        amountsValid = true;
        if (statusEl) {
            statusEl.className = 'mixed-status-badge text-success';
            statusEl.textContent = `✓ Total cubierto (${currency}${checkoutTotalVal.toFixed(2)})`;
        }
    } else if (diff > 0.01) {
        if (statusEl) {
            statusEl.className = 'mixed-status-badge text-danger';
            statusEl.textContent = `Falta asignar: ${currency}${diff.toFixed(2)}`;
        }
    } else {
        if (statusEl) {
            statusEl.className = 'mixed-status-badge text-danger';
            statusEl.textContent = `Excedente: ${currency}${Math.abs(diff).toFixed(2)}`;
        }
    }

    const digitalInfo = document.getElementById('checkout-digital-info');
    const digitalRow = rawRows.find(r => r.amount > 0 && (r.method === 'transfer' || r.method === 'mercadopago'));
    if (typeof actualizarAvisoQrMp === 'function') actualizarAvisoQrMp(rawRows.some(r => r.amount > 0 && r.method === 'mercadopago'));
    if (digitalInfo) {
        if (digitalRow) {
            digitalInfo.style.display = 'block';
            const aliasEl = document.getElementById('checkout-digital-alias');
            const holderEl = document.getElementById('checkout-digital-holder');
            const titleEl = document.getElementById('checkout-digital-title');
            if (aliasEl) aliasEl.textContent = (state.settings && state.settings.storeAlias) || 'DHMOTOPARTES';
            if (holderEl) holderEl.textContent = (state.settings && state.settings.storeHolder) || 'DANIEL OSCAR HIDALGO';
            if (titleEl) {
                titleEl.innerHTML = digitalRow.method === 'mercadopago'
                    ? '<i data-lucide="qr-code" style="width: 16px; height: 16px; vertical-align: middle;"></i> Datos para Cobro con Mercado Pago / CVU'
                    : '<i data-lucide="arrow-left-right" style="width: 16px; height: 16px; vertical-align: middle;"></i> Datos para Transferencia Bancaria / CBU';
                if (window.lucide) lucide.createIcons();
            }
        } else {
            digitalInfo.style.display = 'none';
        }
    }

    const cashPart = Math.round(rawRows.filter(r => r.method === 'cash' && r.amount > 0).reduce((s, r) => s + r.amount, 0) * 100) / 100;
    const cashHelper = document.getElementById('checkout-mixed-cash-helper');
    if (cashHelper) {
        if (cashPart > 0) {
            cashHelper.style.display = 'flex';
            const cashInput = document.getElementById('checkout-mixed-cash-received');
            const cashChangeEl = document.getElementById('checkout-mixed-change-display');
            const cashGiven = cashInput && cashInput.value.trim() !== '' ? (parseFloat(cashInput.value) || 0) : cashPart;
            const change = Math.max(0, cashGiven - cashPart);
            if (cashChangeEl) cashChangeEl.textContent = `${currency}${change.toFixed(2)}`;
        } else {
            cashHelper.style.display = 'none';
        }
    }

    const creditPart = Math.round(rawRows.filter(r => r.method === 'credit' && r.amount > 0).reduce((s, r) => s + r.amount, 0) * 100) / 100;
    const creditInfo = document.getElementById('checkout-credit-info');
    let creditValid = true;
    if (creditPart > 0) {
        if (creditInfo) creditInfo.style.display = 'block';
        creditValid = updateCreditCheckoutValidation(creditPart);
    } else if (creditInfo) {
        creditInfo.style.display = 'none';
    }

    if (confirmBtn) {
        confirmBtn.disabled = !(amountsValid && creditValid);
    }
}

// Process Checkout & deduct inventory stocks
async function processCheckout() {
    // Factura: validar tipo y receptor antes de registrar nada
    const cobroFiscalDatos = typeof validarCobroFiscalAntesDeCobrar === 'function'
        ? validarCobroFiscalAntesDeCobrar()
        : { ok: true, receptor: null, letra: null };
    if (!cobroFiscalDatos.ok) return;

    const selectedCustomerId = document.getElementById('cart-customer-select').value;
    let customerName = "Consumidor Final";
    let customer = null;

    if (selectedCustomerId !== "0") {
        customer = state.customers.find(c => c.id === selectedCustomerId);
        if (customer) {
            customerName = customer.name;
        }
    }
    // Receptor de la factura cargado a mano (sin registrarlo como cliente)
    if (!customer && cobroFiscalDatos.receptor && cobroFiscalDatos.receptor.nombre) {
        customerName = cobroFiscalDatos.receptor.nombre;
    }

    // Cart calculations
    const { subtotal, discountAmt, tax, total: baseTotal } = calculateCartTotals();

    // Capture payment details
    const activeMethod = document.querySelector('#checkout-method-selector .method-btn.active').dataset.method;
    const cardSurcharge = activeMethod === 'card' ? roundSaleAmount(baseTotal * 0.10) : 0;
    const total = roundSaleAmount(baseTotal + cardSurcharge);
    checkoutTotalVal = total;

    let finalPaymentMethod = activeMethod;
    let salePayments = [{ method: activeMethod, amount: total }];
    let creditChargeAmount = activeMethod === 'credit' ? total : 0;
    let received = activeMethod === 'cash' ? roundSaleAmount(parseFloat(document.getElementById('checkout-cash-received').value) || 0) : total;
    let change = roundSaleAmount(received - total);
    let cashReceivedMixed = 0;

    if (activeMethod === 'mixed') {
        if (Math.abs(total) < 0.01) {
            finalPaymentMethod = 'cash';
            salePayments = [{ method: 'cash', amount: 0 }];
            creditChargeAmount = 0;
            received = 0;
            change = 0;
        } else {
            const normalized = getNormalizedMixedPayments(total);
            const mixedSum = normalized.reduce((s, p) => s + p.amount, 0);
            if (normalized.length === 0 || Math.abs(mixedSum - total) > 0.01) {
                alert(`La suma de los medios de pago (${state.settings.currency}${mixedSum.toFixed(2)}) debe coincidir con el total a cobrar (${state.settings.currency}${total.toFixed(2)}).`);
                return;
            }
            salePayments = normalized;
            if (normalized.length === 1) {
                finalPaymentMethod = normalized[0].method;
            } else {
                finalPaymentMethod = 'mixed';
            }
            const creditEntry = normalized.find(p => p.method === 'credit');
            creditChargeAmount = creditEntry ? creditEntry.amount : 0;

            const cashEntry = normalized.find(p => p.method === 'cash');
            const cashPart = cashEntry ? cashEntry.amount : 0;
            const mixedCashInput = document.getElementById('checkout-mixed-cash-received');
            const mixedCashEntered = mixedCashInput && mixedCashInput.value.trim() !== '' ? (parseFloat(mixedCashInput.value) || 0) : cashPart;
            cashReceivedMixed = cashPart > 0 ? Math.max(cashPart, mixedCashEntered) : 0;
            change = cashPart > 0 ? Math.max(0, cashReceivedMixed - cashPart) : 0;
            received = total + change;
        }
    }

    if (creditChargeAmount > 0) {
        if (!customer || selectedCustomerId === "0") {
            alert("Debe seleccionar un cliente registrado para realizar una venta a Cuenta Corriente.");
            return;
        }
        if (customer.hasCreditAccount === false) {
            alert(`El cliente ${customer.name} no tiene habilitada la Cuenta Corriente.`);
            return;
        }
        if (customer.creditLimit > 0 && ((customer.deuda || 0) + creditChargeAmount) > customer.creditLimit) {
            alert(`El monto a Cuenta Corriente excede el límite de crédito asignado a ${customer.name}.`);
            return;
        }
    }

    // Mercado Pago con QR: el cliente paga ANTES de registrar la venta (si no paga, no se toca nada)
    let pagoMp = null;
    const mpAmount = Math.round(salePayments.filter(p => p.method === 'mercadopago').reduce((s, p) => s + p.amount, 0) * 100) / 100;
    if (mpAmount > 0 && typeof cobrarConQrMp === 'function' && (await mpCargarEstado()).conectado) {
        const confirmBtnMp = document.getElementById('checkout-confirm-btn');
        if (confirmBtnMp) confirmBtnMp.disabled = true;
        const storeLabel = (state.settings && state.settings.storeName) || 'Local';
        const res = await cobrarConQrMp(mpAmount, `Compra en ${storeLabel}`);
        if (confirmBtnMp) confirmBtnMp.disabled = false;
        if (res.ok) {
            pagoMp = res.pago;
        } else if (res.motivo !== 'manual') {
            return; // cobro cancelado: la venta no se registra
        }
    }

    // Deduct stock in catalog database
    const stockSourceSelect = document.getElementById('cart-stock-source-select');
    const stockSource = stockSourceSelect ? stockSourceSelect.value : 'local';

    state.cart.forEach(cartItem => {
        const prod = state.products.find(p => p.id === cartItem.id);
        if (prod) {
            if (prod.isCombo && prod.components) {
                // Deduct stock of components
                prod.components.forEach(comp => {
                    const compProd = state.products.find(p => p.id === comp.id);
                    if (compProd) {
                        if (stockSource === 'wholesale') {
                            compProd.stockWholesale = Math.max(0, Math.round(((compProd.stockWholesale || 0) - (comp.quantity * cartItem.quantity)) * 1000) / 1000);
                        } else {
                            compProd.stock = Math.max(0, Math.round((compProd.stock - (comp.quantity * cartItem.quantity)) * 1000) / 1000);
                        }
                    }
                });
            } else {
                // Deduct stock of simple product
                if (stockSource === 'wholesale') {
                    prod.stockWholesale = Math.max(0, Math.round(((prod.stockWholesale || 0) - cartItem.quantity) * 1000) / 1000);
                } else if (cartItem.variantId && applyVariantStockDelta(prod, cartItem.variantId, -cartItem.quantity)) {
                    // Stock descontado de la combinación talle/color vendida
                } else {
                    prod.stock = Math.max(0, Math.round((prod.stock - cartItem.quantity) * 1000) / 1000);
                }
            }
        }
    });

    // Folio Generator
    const transactionId = `V-${Date.now().toString().slice(-6)}`;

    // Update customer credit debt & movements if sold on credit (total or partial)
    if (creditChargeAmount > 0 && customer) {
        customer.deuda = Math.round(((customer.deuda || 0) + creditChargeAmount) * 100) / 100;
        if (!customer.ctaCteMovements) customer.ctaCteMovements = [];
        customer.ctaCteMovements.push({
            id: `cc_${Date.now()}`,
            date: new Date().toISOString(),
            type: 'charge',
            amount: creditChargeAmount,
            saleId: transactionId,
            description: finalPaymentMethod === 'mixed'
                ? `Compra Pago Mixto - Parte Cta. Cte. (Venta #${transactionId})`
                : `Compra a Crédito (Venta #${transactionId})`
        });
    }

    // Award loyalty points (1 point per 100 units of currency spent)
    if (customer) {
        const pointsEarned = Math.floor(total / 100);
        customer.points += pointsEarned;
    }

    // Create Sale record
    const saleRecord = {
        id: transactionId,
        date: new Date().toISOString(),
        customerId: selectedCustomerId !== "0" ? selectedCustomerId : null,
        customerName: customerName,
        items: [...state.cart],
        subtotal,
        discount: discountAmt,
        tax,
        cardSurcharge,
        total,
        paymentMethod: finalPaymentMethod,
        payments: salePayments,
        amountReceived: finalPaymentMethod === 'mixed' ? cashReceivedMixed : received,
        cashReceived: finalPaymentMethod === 'mixed' ? cashReceivedMixed : (finalPaymentMethod === 'cash' ? received : 0),
        changeReturned: Math.max(0, change),
        status: "completed",
        stockSource: stockSource
    };
    if (pagoMp) {
        saleRecord.mercadoPago = { ...pagoMp, estado: 'aprobado', fecha: new Date().toISOString() };
    }

    // Check if electronic invoice is requested
    const emitInvoiceCheckbox = document.getElementById('checkout-emit-invoice');
    const shouldEmitInvoice = emitInvoiceCheckbox ? emitInvoiceCheckbox.checked : false;

    saleRecord.estado_fiscal = "no_requerido";
    if (shouldEmitInvoice) {
        saleRecord.receptor = cobroFiscalDatos.receptor;
        saleRecord.letraSolicitada = cobroFiscalDatos.letra;
    }

    if (shouldEmitInvoice) {
        const confirmBtn = document.getElementById('checkout-confirm-btn');
        const originalBtnHtml = confirmBtn.innerHTML;
        confirmBtn.disabled = true;
        confirmBtn.innerHTML = '⌛ Autorizando ARCA...';

        try {
            const fiscalConfig = await loadFiscalConfig();
            if (!fiscalConfig || !fiscalConfig.cuit) {
                throw new Error("No hay configuración fiscal cargada para esta tienda. Configúrala en Ajustes.");
            }

            const result = await facturador.emitirComprobante(saleRecord, fiscalConfig);
            if (result.success) {
                saleRecord.estado_fiscal = "emitido";
                saleRecord.nro_comprobante = result.nroComprobante;
                saleRecord.cae = result.cae;
                saleRecord.cae_vto = result.caeFchVto;
                saleRecord.letra_comprobante = result.letra || null;
                saleRecord.cbte_tipo = result.cbteTipo || null;
                saleRecord.receptor_fiscal = result.receptor || null;
                saleRecord.importes_fiscales = result.importes || null;
                saleRecord.emisor_fiscal = result.emisor || null;
            } else {
                throw new Error(result.error || "Error desconocido al autorizar CAE.");
            }
        } catch (err) {
            console.error("Facturación electrónica fallida:", err);
            saleRecord.estado_fiscal = "pendiente";
            saleRecord.error_fiscal = err.message;
            alert("⚠️ La venta se registró con éxito, pero la facturación electrónica falló:\n" + err.message + "\n\nPuede reintentar la facturación desde el Historial de Ventas.");
        } finally {
            confirmBtn.disabled = false;
            confirmBtn.innerHTML = originalBtnHtml;
        }
    }

    state.sales.push(saleRecord);

    // Persist to local DB
    saveDatabase();
    if (pagoMp) invocarMercadoPago('link_sale', { order_id: pagoMp.order_id, sale_id: transactionId });

    // Close checkout and clear cart
    closeModal('modal-checkout');
    state.cart = [];
    cartDiscount = { type: 'amount', value: 0 };
    renderCart();

    // Render and print receipt
    renderPOS(); // update POS view
    playScanSound('success');
    viewSaleDetail(transactionId);
}

