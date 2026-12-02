/* ==========================================================================
   Catalog Shopping Cart Logic
   ========================================================================== */
let catalogCart = [];

window.addCatalogCartItem = function (productId) {
    const product = state.products.find(p => p.id === productId);
    if (!product) return;

    if (product.stock <= 0) {
        playScanSound('fail');
        alert(`El artículo "${product.name}" no tiene stock disponible.`);
        return;
    }

    const existing = catalogCart.find(item => item.id === productId);
    if (existing) {
        if (existing.quantity >= product.stock) {
            playScanSound('warning');
            alert(`No puedes agregar más unidades. Stock máximo disponible: ${product.stock}`);
            return;
        }
        existing.quantity += 1;
    } else {
        catalogCart.push({
            id: product.id,
            sku: product.sku,
            name: product.name,
            price: product.price,
            quantity: 1
        });
    }

    playScanSound('success');
    renderCatalogCart();

    // Add pulse animation feedback to cart button
    const fabBtn = document.getElementById('catalog-cart-btn');
    if (fabBtn) {
        fabBtn.classList.add('pulse-animation');
        setTimeout(() => fabBtn.classList.remove('pulse-animation'), 500);
    }
};

window.updateCatalogCartItemQty = function (productId, delta) {
    const item = catalogCart.find(i => i.id === productId);
    if (!item) return;

    const product = state.products.find(p => p.id === productId);
    if (!product) return;

    const newQty = item.quantity + delta;
    if (newQty <= 0) {
        window.removeCatalogCartItem(productId);
        return;
    }

    if (newQty > product.stock) {
        playScanSound('warning');
        alert(`Stock máximo disponible: ${product.stock}`);
        return;
    }

    item.quantity = newQty;
    playScanSound('success');
    renderCatalogCart();
};

window.removeCatalogCartItem = function (productId) {
    catalogCart = catalogCart.filter(i => i.id !== productId);
    playScanSound('warning');
    renderCatalogCart();
};

window.renderCatalogCart = function () {
    const container = document.getElementById('catalog-cart-items-container');
    const badge = document.getElementById('catalog-cart-badge');
    const totalDisplay = document.getElementById('catalog-cart-total');
    const checkoutBtn = document.getElementById('catalog-cart-checkout-btn');
    const currency = state.settings.currency || '$';

    if (!container) return;

    const totalItems = catalogCart.reduce((sum, item) => sum + item.quantity, 0);

    let totalPrice = 0;
    catalogCart.forEach(item => {
        const prod = state.products.find(p => p.id === item.id);
        const retailPrice = prod ? prod.price : item.price;
        const wholesalePrice = prod ? (parseFloat(prod.priceWholesale !== undefined ? prod.priceWholesale : prod.priceDiscount) || 0) : 0;
        const isWholesaleActive = item.quantity >= 5 && wholesalePrice > 0 && wholesalePrice < retailPrice;
        const unitPrice = isWholesaleActive ? wholesalePrice : retailPrice;
        totalPrice += unitPrice * item.quantity;
    });

    if (badge) {
        if (totalItems > 0) {
            badge.textContent = totalItems;
            badge.style.display = 'block';
        } else {
            badge.style.display = 'none';
        }
    }

    if (totalDisplay) {
        totalDisplay.textContent = `${currency}${totalPrice.toFixed(2)}`;
    }

    if (catalogCart.length === 0) {
        container.innerHTML = `
            <div class="cart-empty-state">
                <i data-lucide="shopping-cart" class="cart-empty-icon" style="width: 48px; height: 48px; opacity: 0.3; margin-bottom: 10px;"></i>
                <p>Tu carrito está vacío.</p>
                <span style="font-size: 12px; color: var(--text-muted);">Agrega productos del catálogo para comenzar.</span>
            </div>
        `;
        if (checkoutBtn) checkoutBtn.disabled = true;
    } else {
        if (checkoutBtn) checkoutBtn.disabled = false;
        let itemsHtml = '';
        catalogCart.forEach(item => {
            const prod = state.products.find(p => p.id === item.id);
            const retailPrice = prod ? prod.price : item.price;
            const wholesalePrice = prod ? (parseFloat(prod.priceWholesale !== undefined ? prod.priceWholesale : prod.priceDiscount) || 0) : 0;
            const hasWholesaleOption = wholesalePrice > 0 && wholesalePrice < retailPrice;
            const isWholesaleActive = item.quantity >= 5 && hasWholesaleOption;
            const unitPrice = isWholesaleActive ? wholesalePrice : retailPrice;
            const itemSubtotal = unitPrice * item.quantity;

            let priceDisplayHtml = `<div class="catalog-cart-item-price">${currency}${unitPrice.toFixed(2)} c/u</div>`;
            if (isWholesaleActive) {
                priceDisplayHtml = `
                    <div class="catalog-cart-item-price">
                        <span style="text-decoration: line-through; font-size: 11px; color: var(--text-muted); margin-right: 4px;">${currency}${retailPrice.toFixed(2)}</span>
                        <strong>${currency}${unitPrice.toFixed(2)} c/u</strong>
                    </div>
                    <div class="cart-wholesale-badge"><i data-lucide="sparkles" style="width:10px; height:10px;"></i> Precio Mayorista Aplicado</div>
                `;
            } else if (hasWholesaleOption) {
                const needed = 5 - item.quantity;
                priceDisplayHtml += `<div class="cart-wholesale-hint">💡 Faltan ${needed} un. para precio mayorista (${currency}${wholesalePrice.toFixed(2)})</div>`;
            }

            itemsHtml += `
                <div class="catalog-cart-item">
                    <div class="catalog-cart-item-details">
                        <div class="catalog-cart-item-title">${item.name}</div>
                        ${priceDisplayHtml}
                    </div>
                    <div class="catalog-cart-item-qty-actions">
                        <button class="qty-btn" onclick="updateCatalogCartItemQty('${item.id}', -1)">-</button>
                        <span class="qty-val">${item.quantity}</span>
                        <button class="qty-btn" onclick="updateCatalogCartItemQty('${item.id}', 1)">+</button>
                    </div>
                    <div class="catalog-cart-item-total">
                        ${currency}${itemSubtotal.toFixed(2)}
                    </div>
                    <button class="btn btn-icon" onclick="removeCatalogCartItem('${item.id}')" style="color: var(--danger); margin-left: 10px;" title="Eliminar del carrito">
                        <i data-lucide="trash-2" style="width: 16px; height: 16px;"></i>
                    </button>
                </div>
            `;
        });
        container.innerHTML = itemsHtml;
    }

    if (window.lucide) lucide.createIcons();
};

window.openCatalogCartModal = function () {
    renderCatalogCart();
    openModal('modal-catalog-cart');
};

window.openCatalogCheckoutModal = function () {
    closeModal('modal-catalog-cart');

    const summaryContainer = document.getElementById('cat-checkout-items-summary');
    const totalDisplay = document.getElementById('cat-checkout-total-display');
    const currency = state.settings.currency || '$';

    let totalPrice = 0;
    if (summaryContainer) {
        let summaryHtml = '';
        catalogCart.forEach(item => {
            const prod = state.products.find(p => p.id === item.id);
            const retailPrice = prod ? prod.price : item.price;
            const wholesalePrice = prod ? (parseFloat(prod.priceWholesale !== undefined ? prod.priceWholesale : prod.priceDiscount) || 0) : 0;
            const isWholesaleActive = item.quantity >= 5 && wholesalePrice > 0 && wholesalePrice < retailPrice;
            const unitPrice = isWholesaleActive ? wholesalePrice : retailPrice;
            const itemSubtotal = unitPrice * item.quantity;
            totalPrice += itemSubtotal;

            const badgeHtml = isWholesaleActive ? `<small style="color: var(--primary); font-weight: bold; margin-left: 4px;">(Mayorista 5+ un.)</small>` : '';

            summaryHtml += `
                <div style="display: flex; justify-content: space-between; margin-bottom: 4px; font-size: 13px;">
                    <span>${item.quantity}x ${item.name}${badgeHtml}</span>
                    <span>${currency}${itemSubtotal.toFixed(2)}</span>
                </div>
            `;
        });
        summaryContainer.innerHTML = summaryHtml;
    } else {
        catalogCart.forEach(item => {
            const prod = state.products.find(p => p.id === item.id);
            const retailPrice = prod ? prod.price : item.price;
            const wholesalePrice = prod ? (parseFloat(prod.priceWholesale !== undefined ? prod.priceWholesale : prod.priceDiscount) || 0) : 0;
            const isWholesaleActive = item.quantity >= 5 && wholesalePrice > 0 && wholesalePrice < retailPrice;
            const unitPrice = isWholesaleActive ? wholesalePrice : retailPrice;
            totalPrice += unitPrice * item.quantity;
        });
    }

    if (totalDisplay) {
        totalDisplay.textContent = `${currency}${totalPrice.toFixed(2)}`;
    }

    const catDisplayAlias = document.getElementById('cat-display-alias');
    if (catDisplayAlias) {
        catDisplayAlias.textContent = state.settings.storeAlias || 'DHMOTOPARTES';
    }
    const catDisplayHolder = document.getElementById('cat-display-holder');
    if (catDisplayHolder) {
        catDisplayHolder.textContent = state.settings.storeHolder || 'DANIEL OSCAR HIDALGO';
    }

    const paymentSelect = document.getElementById('cat-cust-payment');
    const transferInfo = document.getElementById('catalog-checkout-transfer-info');
    if (paymentSelect && transferInfo) {
        const toggleTransferInfo = () => {
            const val = paymentSelect.value;
            if (val.includes('Transferencia') || val.includes('Mercado Pago')) {
                transferInfo.style.display = 'block';
            } else {
                transferInfo.style.display = 'none';
            }
        };
        toggleTransferInfo();
        paymentSelect.onchange = toggleTransferInfo;
    }

    openModal('modal-catalog-checkout');
};

window.copyStoreAlias = function () {
    const alias = (state.settings && state.settings.storeAlias) || 'DHMOTOPARTES';
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(alias).then(() => {
            const textSpan = document.getElementById('copy-alias-text');
            if (textSpan) {
                const orig = textSpan.textContent;
                textSpan.textContent = '¡Copiado!';
                setTimeout(() => { textSpan.textContent = orig; }, 2000);
            }
        }).catch(err => {
            console.error('Failed to copy alias:', err);
        });
    } else {
        alert(`Alias: ${alias}`);
    }
};

window.backToCatalogCart = function () {
    closeModal('modal-catalog-checkout');
    openModal('modal-catalog-cart');
};

window.sendCatalogOrder = function (e) {
    if (e) e.preventDefault();

    const name = document.getElementById('cat-cust-name').value.trim();
    const phone = document.getElementById('cat-cust-phone').value.trim();
    const address = document.getElementById('cat-cust-address').value.trim();
    const payment = document.getElementById('cat-cust-payment').value;

    if (!name || !phone || !address || !payment) {
        alert("Por favor completa todos los campos obligatorios.");
        return;
    }

    const currency = state.settings.currency || '$';
    let totalPrice = 0;
    const storeName = state.settings.storeName || "DHMotopartes";

    let message = `*¡Hola ${storeName}!* Me gustaría realizar el siguiente pedido:\n\n`;
    message += `*🛒 DETALLE DEL PEDIDO:*\n`;
    catalogCart.forEach(item => {
        const prod = state.products.find(p => p.id === item.id);
        const retailPrice = prod ? prod.price : item.price;
        const wholesalePrice = prod ? (parseFloat(prod.priceWholesale !== undefined ? prod.priceWholesale : prod.priceDiscount) || 0) : 0;
        const isWholesaleActive = item.quantity >= 5 && wholesalePrice > 0 && wholesalePrice < retailPrice;
        const unitPrice = isWholesaleActive ? wholesalePrice : retailPrice;
        const itemSubtotal = unitPrice * item.quantity;
        totalPrice += itemSubtotal;

        const wsTag = isWholesaleActive ? ' - _Mayorista 5+ un._' : '';
        message += `- ${item.quantity}x _${item.name}_ (${currency}${unitPrice.toFixed(2)} c/u${wsTag}) -> *Total: ${currency}${itemSubtotal.toFixed(2)}*\n`;
    });
    message += `\n*💰 TOTAL A PAGAR:* *${currency}${totalPrice.toFixed(2)}*\n\n`;

    message += `*👤 DATOS DEL CLIENTE:*\n`;
    message += `- *Nombre:* ${name}\n`;
    message += `- *WhatsApp/Teléfono:* ${phone}\n`;
    message += `- *Dirección / Notas:* ${address}\n`;
    message += `- *Método de Pago:* ${payment}\n`;
    if (payment.includes('Transferencia') || payment.includes('Mercado Pago')) {
        const alias = state.settings.storeAlias || 'DHMOTOPARTES';
        const holder = state.settings.storeHolder || 'DANIEL OSCAR HIDALGO';
        message += `- *Alias para Transferir:* ${alias}\n`;
        message += `- *Titular de la Cuenta:* ${holder}\n`;
    }
    message += `\n`;

    message += `Quedo atento/a para coordinar la entrega y el pago. ¡Muchas gracias!`;

    let waNumber = state.settings.whatsapp || "+5491155551234";
    waNumber = waNumber.replace(/[^\d]/g, '');

    const waUrl = `https://api.whatsapp.com/send?phone=${waNumber}&text=${encodeURIComponent(message)}`;

    window.open(waUrl, '_blank');

    catalogCart = [];
    renderCatalogCart();
    closeModal('modal-catalog-checkout');
    document.getElementById('catalog-checkout-form').reset();

    alert("¡Pedido generado con éxito! Se ha abierto una pestaña para enviar el mensaje por WhatsApp.");
};

// ==========================================================================
// COMBOS & BUNDLES UTILITIES & EVENT HANDLERS
// ==========================================================================
let tempComboComponents = [];

