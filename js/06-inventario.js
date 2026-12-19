/* ==========================================================================
   3. INVENTORY VIEW CONTROLLER
   ========================================================================== */
function renderInventory() {
    // Populate category filters
    const filterCat = document.getElementById('inventory-filter-category');
    const prodCatSelect = document.getElementById('prod-category');

    const categories = state.settings.categories || [];

    if (filterCat) {
        const opts = ['<option value="">Todas las categorías</option>'];
        categories.forEach(cat => {
            opts.push(`<option value="${cat}">${cat}</option>`);
        });
        filterCat.innerHTML = opts.join('');
    }

    if (prodCatSelect) {
        const opts = ['<option value="">Seleccione una categoría</option>'];
        categories.forEach(cat => {
            opts.push(`<option value="${cat}">${cat}</option>`);
        });
        prodCatSelect.innerHTML = opts.join('');
    }

    // Render table
    renderInventoryTable();
}

function renderInventoryTable() {
    const searchVal = document.getElementById('inventory-search').value;
    const catVal = document.getElementById('inventory-filter-category').value;
    const stockVal = document.getElementById('inventory-filter-stock').value;
    const tbody = document.getElementById('inventory-table-body');

    // Apply filters with normalized multi-word search and relevance ranking
    const filtered = filterAndRankProducts(state.products, searchVal, {
        category: catVal,
        extraFilter: (p) => {
            if (!stockVal) return true;
            const stockLocal = p.isCombo ? window.getComboStock(p, 'local') : p.stock;
            const stockWholesale = p.isCombo ? window.getComboStock(p, 'wholesale') : (p.stockWholesale || 0);
            const minWholesale = p.stockMinWholesale !== undefined ? p.stockMinWholesale : 5;

            if (stockVal === 'low') {
                return (stockLocal > 0 && stockLocal <= p.stockMin) || (stockWholesale > 0 && stockWholesale <= minWholesale);
            }
            if (stockVal === 'out') {
                return stockLocal <= 0 || stockWholesale <= 0;
            }
            if (stockVal === 'ok') {
                return stockLocal > p.stockMin && stockWholesale > minWholesale;
            }
            return true;
        }
    });

    // Pagination slice
    const totalItems = filtered.length;
    const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
    if (inventoryPage > totalPages) inventoryPage = totalPages;

    const startIdx = (inventoryPage - 1) * itemsPerPage;
    const endIdx = startIdx + itemsPerPage;
    const pageItems = filtered.slice(startIdx, endIdx);

    // Build markup
    if (pageItems.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="13" class="text-center text-muted" style="padding: 40px;">
                    No se registran productos con los filtros seleccionados.
                </td>
            </tr>
        `;
        document.getElementById('inventory-pagination').innerHTML = '';
        return;
    }

    let rowsHtml = '';
    pageItems.forEach(p => {
        const marginL1 = p.price > 0 ? ((p.price - p.cost) / p.price) * 100 : 0;
        const wholesalePrice = parseFloat(p.priceWholesale) || 0;
        const marginL2 = wholesalePrice > 0 ? ((wholesalePrice - p.cost) / wholesalePrice) * 100 : 0;

        const stockLocal = p.isCombo ? window.getComboStock(p, 'local') : p.stock;
        let stockLocalBadge = 'ok';
        let stockLocalText = p.isFractional ? `${stockLocal}` : `${stockLocal} U.`;
        if (stockLocal <= 0) {
            stockLocalBadge = 'out';
            stockLocalText = 'Sin Stock';
        } else if (stockLocal <= p.stockMin) {
            stockLocalBadge = 'low';
            stockLocalText = `${stockLocal} (Bajo)`;
        }

        const stockWholesale = p.isCombo ? window.getComboStock(p, 'wholesale') : (p.stockWholesale || 0);
        let stockWholesaleBadge = 'ok';
        let stockWholesaleText = p.isFractional ? `${stockWholesale}` : `${stockWholesale} U.`;
        const minWholesale = p.stockMinWholesale !== undefined ? p.stockMinWholesale : 5;
        if (stockWholesale <= 0) {
            stockWholesaleBadge = 'out';
            stockWholesaleText = 'Sin Stock';
        } else if (stockWholesale <= minWholesale) {
            stockWholesaleBadge = 'low';
            stockWholesaleText = `${stockWholesale} (Bajo)`;
        }

        const nameCell = p.isCombo 
            ? `<div class="flex-align-center" style="gap: 6px; display: inline-flex;">${p.name} <span class="badge badge-primary" style="font-size: 10px; padding: 2px 6px; background-color: var(--primary); color: #fff; border-radius: var(--radius-sm); font-weight: bold; margin-left: 6px;">Combo</span></div>`
            : p.name;

        rowsHtml += `
            <tr>
                <td style="font-weight: 700;">${p.sku}</td>
                <td style="font-weight: 500;">${nameCell}</td>
                <td>${p.category}</td>
                <td class="text-right">${state.settings.currency}${p.cost.toFixed(2)}</td>
                <td class="text-right" style="font-weight: 700;">${state.settings.currency}${p.price.toFixed(2)}</td>
                <td class="text-right">${state.settings.currency}${wholesalePrice.toFixed(2)}</td>
                <td class="text-center text-emerald" style="font-weight: 600;">${marginL1.toFixed(0)}%</td>
                <td class="text-center text-amber" style="font-weight: 600;">${marginL2.toFixed(0)}%</td>
                <td class="text-center">
                    <span class="stock-pill ${stockLocalBadge}">${stockLocalText}</span>
                </td>
                <td class="text-center text-muted">${p.stockMin}</td>
                <td class="text-center">
                    <span class="stock-pill ${stockWholesaleBadge}">${stockWholesaleText}</span>
                </td>
                <td class="text-center text-muted">${minWholesale}</td>
                <td class="text-center">
                    <div class="table-action-btn-group">
                        <button class="btn btn-secondary btn-icon-only" onclick="editProduct('${p.id}')" title="Editar"><i data-lucide="edit-3" style="width:14px; height:14px;"></i></button>
                        <button class="btn btn-danger btn-outline btn-icon-only" onclick="deleteProduct('${p.id}')" title="Eliminar"><i data-lucide="trash-2" style="width:14px; height:14px;"></i></button>
                    </div>
                </td>
            </tr>
        `;
    });
    tbody.innerHTML = rowsHtml;

    // Render pagination footer
    document.getElementById('inventory-pagination').innerHTML = `
        <span>Mostrando registros ${startIdx + 1}-${Math.min(endIdx, totalItems)} de ${totalItems}</span>
        <div class="flex-align-center" style="gap: 8px;">
            <button class="btn btn-secondary btn-icon-only" onclick="changeInventoryPage(-1)" ${inventoryPage === 1 ? 'disabled' : ''}><i data-lucide="chevron-left" style="width:14px; height:14px;"></i></button>
            <span>Pág. ${inventoryPage} de ${totalPages}</span>
            <button class="btn btn-secondary btn-icon-only" onclick="changeInventoryPage(1)" ${inventoryPage === totalPages ? 'disabled' : ''}><i data-lucide="chevron-right" style="width:14px; height:14px;"></i></button>
        </div>
    `;

    if (window.lucide) lucide.createIcons();
}

window.changeInventoryPage = function (delta) {
    inventoryPage += delta;
    renderInventoryTable();
};

/**
 * Generates a random uppercase SKU (e.g. "DH-7K4M9P") guaranteed not to collide
 * with any existing product SKU or any additional SKUs in the provided collection.
 */
function generateUniqueProductSku(extraUsedSkus = null) {
    const used = new Set();
    if (typeof state !== 'undefined' && Array.isArray(state.products)) {
        state.products.forEach(p => {
            const s = (p && p.sku ? String(p.sku) : '').trim().toUpperCase();
            if (s) used.add(s);
        });
    }
    if (extraUsedSkus) {
        extraUsedSkus.forEach(s => {
            const norm = (s ? String(s) : '').trim().toUpperCase();
            if (norm) used.add(norm);
        });
    }

    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const randomChunk = (len) => {
        let out = '';
        if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
            const bytes = new Uint32Array(len);
            crypto.getRandomValues(bytes);
            for (let i = 0; i < len; i++) {
                out += alphabet[bytes[i] % alphabet.length];
            }
        } else {
            for (let i = 0; i < len; i++) {
                out += alphabet[Math.floor(Math.random() * alphabet.length)];
            }
        }
        return out;
    };

    for (let attempt = 0; attempt < 1000; attempt++) {
        const candidate = `DH-${randomChunk(6)}`;
        if (!used.has(candidate)) {
            return candidate;
        }
    }

    let fallback = `DH-${Date.now().toString(36).toUpperCase()}-${randomChunk(4)}`;
    while (used.has(fallback)) {
        fallback = `DH-${Date.now().toString(36).toUpperCase()}-${randomChunk(4)}`;
    }
    return fallback;
}

// Create or edit product in DB
async function saveProduct(e) {
    e.preventDefault();

    const id = document.getElementById('product-id-field').value;
    // El id del producto nuevo se define antes, para que la autorización sea para ESE producto
    const newProductId = id ? null : `p_${Date.now()}`;
    const authName = (document.getElementById('prod-name').value || '').trim();
    if (!(await requireInventoryAuth(id ? 'Modificar producto en inventario' : 'Cargar nuevo producto al inventario',
        { action: id ? 'edit' : 'create', productId: id || newProductId, productName: authName }))) {
        return;
    }
    let sku = document.getElementById('prod-sku').value.trim().toUpperCase();
    const name = document.getElementById('prod-name').value.trim();
    const category = document.getElementById('prod-category').value;
    const cost = parseFloat(document.getElementById('prod-cost').value) || 0;
    const price = parseFloat(document.getElementById('prod-price').value) || 0;
    const priceWholesale = parseFloat(document.getElementById('prod-price-wholesale').value) || 0;
    
    const isFractional = document.getElementById('prod-is-fractional').checked;
    const ivaSel = document.getElementById('prod-iva-alicuota');
    const ivaAlicuota = ivaSel ? (ivaSel.value === 'EX' ? 'EX' : (parseInt(ivaSel.value, 10) || 5)) : 5;
    const stock = isFractional ? (parseFloat(document.getElementById('prod-stock').value) || 0) : (parseInt(document.getElementById('prod-stock').value) || 0);
    const stockMin = isFractional ? (parseFloat(document.getElementById('prod-stock-min').value) || 0) : (parseInt(document.getElementById('prod-stock-min').value) || 5);

    const stockWholesale = isFractional ? (parseFloat(document.getElementById('prod-stock-wholesale').value) || 0) : (parseInt(document.getElementById('prod-stock-wholesale').value) || 0);
    const stockMinWholesale = isFractional ? (parseFloat(document.getElementById('prod-stock-wholesale-min').value) || 0) : (parseInt(document.getElementById('prod-stock-wholesale-min').value) || 5);

    const isFileMode = document.getElementById('prod-image-src-file').checked;
    const image = isFileMode ? tempProductImageBase64 : document.getElementById('prod-image').value.trim();

    const isCombo = document.getElementById('prod-type-combo').checked;

    // Talles / colores con stock por combinación
    const hasVariants = isVariantsEditorEnabled();
    if (hasVariants) {
        if (isCombo || isFractional) {
            alert('Los talles/colores solo se pueden usar en productos simples no fraccionables. Desmarque "Combo" o "Fraccionable", o quite los talles.');
            return;
        }
        if (tempProductVariants.length === 0) {
            alert('Agregue al menos una combinación de talle/color, o desmarque "Tiene Talles / Colores".');
            return;
        }
    }
    const variants = hasVariants
        ? tempProductVariants.map(v => ({
            id: v.id,
            size: (v.size || '').trim(),
            color: (v.color || '').trim(),
            stock: Math.max(0, parseInt(v.stock, 10) || 0)
        }))
        : [];
    const effectiveStock = hasVariants ? variants.reduce((sum, v) => sum + v.stock, 0) : stock;
    const finalStock = isCombo ? 0 : effectiveStock;
    const finalStockWholesale = isCombo ? 0 : stockWholesale;

    // Auto-generate unique random SKU on creation if omitted; require non-empty on edit
    if (!id) {
        if (!sku) {
            sku = generateUniqueProductSku();
        }
        const skuExists = state.products.find(p => (p.sku || '').trim().toUpperCase() === sku);
        if (skuExists) {
            alert(`Ya existe un repuesto con el SKU: ${sku}`);
            return;
        }

        state.products.push({
            id: newProductId,
            sku, name, category, cost, price, priceWholesale, 
            priceDiscount: priceWholesale, // mantener por compatibilidad
            stock: finalStock, 
            stockMin,
            stockWholesale: finalStockWholesale,
            stockMinWholesale,
            image,
            isCombo,
            isFractional,
            ivaAlicuota,
            components: isCombo ? [...tempComboComponents] : [],
            variants,
            updatedAt: Date.now()
        });
    } else {
        if (!sku) {
            alert('El SKU / Código Único no puede estar vacío al editar un repuesto.');
            document.getElementById('prod-sku').focus();
            return;
        }
        const skuExists = state.products.find(p => (p.sku || '').trim().toUpperCase() === sku && p.id !== id);
        if (skuExists) {
            alert(`Ya existe otro repuesto con el SKU: ${sku}`);
            return;
        }

        const product = state.products.find(p => p.id === id);
        if (product) {
            const oldSku = product.sku;
            product.sku = sku;
            product.name = name;
            product.category = category;
            product.cost = cost;
            product.price = price;
            product.priceWholesale = priceWholesale;
            product.priceDiscount = priceWholesale; // mantener por compatibilidad
            product.isCombo = isCombo;
            product.isFractional = isFractional;
            product.ivaAlicuota = ivaAlicuota;
            product.components = isCombo ? [...tempComboComponents] : [];
            product.variants = variants;
            product.updatedAt = Date.now();
            if (!isCombo) {
                product.stock = effectiveStock;
                product.stockWholesale = stockWholesale;
            } else {
                product.stock = 0;
                product.stockWholesale = 0;
            }
            product.stockMin = stockMin;
            product.stockMinWholesale = stockMinWholesale;
            product.image = image;

            // Sincronizar SKU en combos si este producto forma parte de algún kit/combo
            if (oldSku !== sku) {
                state.products.forEach(otherProd => {
                    if (otherProd.isCombo && Array.isArray(otherProd.components)) {
                        otherProd.components.forEach(comp => {
                            if (comp.id === id) {
                                comp.sku = sku;
                                comp.name = name;
                            }
                        });
                    }
                });
            }
        }
    }

    saveDatabase();
    closeModal('modal-product');
    renderInventory();
    playScanSound('success');
}

window.editProduct = function (id) {
    const p = state.products.find(prod => prod.id === id);
    if (!p) return;

    document.getElementById('product-modal-title').textContent = isVariantsFeatureAllowedForStore() ? "Editar Producto" : "Editar Repuesto";
    document.getElementById('product-id-field').value = p.id;
    document.getElementById('prod-sku').value = p.sku;
    document.getElementById('prod-sku').readOnly = false;
    document.getElementById('prod-name').value = p.name;
    document.getElementById('prod-category').value = p.category;
    document.getElementById('prod-cost').value = p.cost;
    document.getElementById('prod-price').value = p.price;
    document.getElementById('prod-price-wholesale').value = p.priceWholesale || p.priceDiscount || 0;
    document.getElementById('prod-stock-min').value = p.stockMin;
    document.getElementById('prod-stock-wholesale-min').value = p.stockMinWholesale !== undefined ? p.stockMinWholesale : 5;
    document.getElementById('prod-is-fractional').checked = p.isFractional || false;
    const ivaSelEdit = document.getElementById('prod-iva-alicuota');
    if (ivaSelEdit) ivaSelEdit.value = String(p.ivaAlicuota !== undefined && p.ivaAlicuota !== null && p.ivaAlicuota !== '' ? p.ivaAlicuota : 5);

    const isCombo = p.isCombo || false;
    document.getElementById('prod-type-simple').checked = !isCombo;
    document.getElementById('prod-type-combo').checked = isCombo;

    const stockInput = document.getElementById('prod-stock');
    const stockWholesaleInput = document.getElementById('prod-stock-wholesale');
    const comboSection = document.getElementById('combo-components-section');

    if (isCombo) {
        if (stockInput) {
            stockInput.value = window.getComboStock(p, 'local');
            stockInput.readOnly = true;
        }
        if (stockWholesaleInput) {
            stockWholesaleInput.value = window.getComboStock(p, 'wholesale');
            stockWholesaleInput.readOnly = true;
        }
        if (comboSection) comboSection.style.display = 'block';
        tempComboComponents = [...(p.components || [])];
    } else {
        if (stockInput) {
            stockInput.value = p.stock;
            stockInput.readOnly = false;
        }
        if (stockWholesaleInput) {
            stockWholesaleInput.value = p.stockWholesale !== undefined ? p.stockWholesale : 0;
            stockWholesaleInput.readOnly = false;
        }
        if (comboSection) comboSection.style.display = 'none';
        tempComboComponents = [];
    }
    window.updateComboComponentsTable();
    window.setVariantsEditorState(productHasVariants(p), p.variants || []);

    // Reset image uploader UI first
    tempProductImageBase64 = "";
    const fileInput = document.getElementById('prod-image-file-input');
    if (fileInput) fileInput.value = "";

    const hasBase64Image = p.image && p.image.startsWith('data:image/');

    if (hasBase64Image) {
        const fileRadio = document.getElementById('prod-image-src-file');
        if (fileRadio) fileRadio.checked = true;

        tempProductImageBase64 = p.image;
        const previewImg = document.getElementById('prod-image-preview-img');
        if (previewImg) previewImg.src = p.image;

        const previewContainer = document.getElementById('prod-image-preview-container');
        if (previewContainer) previewContainer.style.display = 'flex';

        const dropzone = document.getElementById('prod-image-dropzone');
        if (dropzone) dropzone.style.display = 'none';

        const urlGroup = document.getElementById('prod-image-url-group');
        if (urlGroup) urlGroup.style.display = 'none';

        const urlInput = document.getElementById('prod-image');
        if (urlInput) urlInput.value = '';

        // Show file size information
        const sizeInKb = Math.round((p.image.length * 3 / 4) / 1024);
        const sizeInfo = document.getElementById('prod-image-size-info');
        if (sizeInfo) sizeInfo.textContent = `Optimizado: ~${sizeInKb} KB`;
    } else {
        const urlRadio = document.getElementById('prod-image-src-url');
        if (urlRadio) urlRadio.checked = true;

        const urlInput = document.getElementById('prod-image');
        if (urlInput) urlInput.value = p.image || '';

        const previewContainer = document.getElementById('prod-image-preview-container');
        if (previewContainer) previewContainer.style.display = 'none';

        const dropzone = document.getElementById('prod-image-dropzone');
        if (dropzone) dropzone.style.display = 'none';

        const urlGroup = document.getElementById('prod-image-url-group');
        if (urlGroup) urlGroup.style.display = 'block';
    }

    openModal('modal-product');
};

window.deleteProduct = async function (id) {
    if (confirm("¿Estás seguro de que deseas eliminar este producto del catálogo?")) {
        const toDelete = state.products.find(p => p.id === id);
        if (!(await requireInventoryAuth('Eliminar producto del inventario',
            { action: 'delete', productId: id, productName: toDelete ? toDelete.name : '' }))) {
            return;
        }
        state.products = state.products.filter(p => p.id !== id);
        saveDatabaseAfterUserDelete();
        renderInventory();
        playScanSound('fail');
    }
};

