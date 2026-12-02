/* ==========================================================================
   8. EXCEL MASS IMPORT CONTROLLER
   ========================================================================== */
let tempExcelProducts = [];

function normalizeHeaderStr(str) {
    if (!str) return '';
    return str.toString().toLowerCase().trim()
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // remove accents
        .replace(/[_\-\.]+/g, " ") // replace underscores, dashes, dots with space
        .replace(/\s+/g, " "); // collapse spaces
}

function findExcelColumnIndex(headers, targets, fallbackKeywords = [], excludeKeywords = []) {
    // 1. Exact match with normalized headers
    for (let i = 0; i < headers.length; i++) {
        if (headers[i] === undefined || headers[i] === null) continue;
        const rawH = headers[i].toString().toLowerCase().trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        const cleanH = normalizeHeaderStr(headers[i]);
        if (targets.includes(rawH) || targets.includes(cleanH)) {
            return i;
        }
    }
    // 2. Substring/fuzzy match with fallback keywords (if provided)
    if (fallbackKeywords && fallbackKeywords.length > 0) {
        for (let i = 0; i < headers.length; i++) {
            if (headers[i] === undefined || headers[i] === null) continue;
            const cleanH = normalizeHeaderStr(headers[i]);
            const isExcluded = excludeKeywords.some(ex => cleanH.includes(ex));
            if (isExcluded) continue;
            const hasKeyword = fallbackKeywords.some(fb => cleanH.includes(fb));
            if (hasKeyword) {
                return i;
            }
        }
    }
    return -1;
}

async function handleExcelImport(e) {
    const file = e.target.files[0];
    if (!file) return;
    
    try {
        await ensureXLSX();
    } catch (err) {
        alert(err.message);
        return;
    }
    
    const reader = new FileReader();
    reader.onload = function (evt) {
        try {
            const data = new Uint8Array(evt.target.result);
            const workbook = XLSX.read(data, { type: 'array' });

            // Read first sheet
            const firstSheetName = workbook.SheetNames[0];
            const worksheet = workbook.Sheets[firstSheetName];

            // Convert to 2D array (header: 1 forces array of arrays)
            const jsonRows = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

            if (jsonRows.length < 2) {
                alert("El archivo Excel no tiene suficientes filas. Debe contener los encabezados y al menos un producto.");
                return;
            }

            const headers = jsonRows[0];

            // Mappings (variations in spanish/english, underscores, abbreviations)
            const skuIdx = findExcelColumnIndex(headers, ['sku', 'codigo', 'code', 'referencia', 'id', 'cod', 'articulo', 'item', 'codigo producto', 'cod producto'], ['sku', 'cod']);
            const nameIdx = findExcelColumnIndex(headers, ['nombre', 'name', 'descripcion', 'producto', 'articulo', 'detalle', 'descripcion producto', 'concepto', 'titulo'], ['nombre', 'descrip', 'producto', 'articulo', 'detalle'], ['categoria', 'codigo', 'cod']);
            const catIdx = findExcelColumnIndex(headers, ['categoria', 'category', 'rubro', 'familia', 'grupo', 'seccion', 'tipo'], ['categor', 'rubro', 'familia']);
            const costIdx = findExcelColumnIndex(headers, ['costo', 'cost', 'compra', 'precio compra', 'costo unitario', 'precio costo', 'costo lista', 'costo unit'], ['costo', 'compra'], ['venta', 'mayorista']);
            const priceIdx = findExcelColumnIndex(headers, ['precio', 'price', 'venta', 'precio venta', 'precio minorista', 'pvp', 'lista 1', 'precio 1', 'precio lista', 'minorista'], ['precio', 'venta', 'pvp'], ['mayorista', 'costo', 'compra', 'descuento']);
            const priceWholesaleIdx = findExcelColumnIndex(headers, ['mayorista', 'wholesale', 'precio mayorista', 'lista 2', 'precio 2', 'descuento', 'discount', 'precio descuento', 'costo mayorista'], ['mayorista', 'lista 2', 'descuento'], ['stock', 'minimo', 'min']);
            const stockIdx = findExcelColumnIndex(headers, ['stock', 'cantidad', 'cant', 'stock local', 'local', 'stock fisico', 'stock real', 'stock actual', 'existencia', 'existencias', 'unidades', 'saldo', 'disponible', 'fisico', 'inventario', 'cant local'], ['stock', 'cant', 'fisic', 'existenc', 'unidad'], ['min', 'alerta', 'mayorista', 'wholesale']);
            const minIdx = findExcelColumnIndex(headers, ['stockmin', 'stock minimo', 'minimo', 'alerta', 'stock minimo local', 'min local'], ['min', 'alerta'], ['mayorista', 'wholesale']);
            const stockWholesaleIdx = findExcelColumnIndex(headers, ['stock mayorista', 'mayorista stock', 'stock wholesale', 'wholesale stock', 'cant mayorista'], ['stock mayorista', 'cant mayorista']);
            const minWholesaleIdx = findExcelColumnIndex(headers, ['stockminwholesale', 'stockmin mayorista', 'stock minimo mayorista', 'minimo mayorista', 'alerta mayorista'], ['min mayorista', 'minimo mayorista']);
            const isFractionalIdx = findExcelColumnIndex(headers, ['fraccionable', 'isfractional', 'fraccion', 'fraccionario', 'decimal', 'pesable', 'a granel'], ['fraccion', 'pesable', 'granel']);

            if (skuIdx === -1) {
                alert("No se pudo detectar la columna 'SKU' o 'Código'. Por favor, asegúrate de que el archivo Excel tenga una columna con uno de estos nombres.");
                return;
            }

            tempExcelProducts = [];
            let duplicates = new Set();

            for (let i = 1; i < jsonRows.length; i++) {
                const row = jsonRows[i];
                if (!row || row.length === 0) continue;

                const rawSku = row[skuIdx];
                const hasSku = rawSku !== undefined && rawSku !== null && rawSku.toString().trim() !== '';
                const hasName = nameIdx !== -1 && row[nameIdx] !== undefined && row[nameIdx] !== null && row[nameIdx].toString().trim() !== '';
                if (!hasSku && !hasName) continue;

                const sku = hasSku
                    ? rawSku.toString().trim().toUpperCase()
                    : generateUniqueProductSku(duplicates);
                if (duplicates.has(sku)) continue; // skip duplicates in the spreadsheet
                duplicates.add(sku);

                // Lookup in current database
                const exists = state.products.find(p => p.sku === sku);

                // Read values with fallbacks
                const name = nameIdx !== -1 && row[nameIdx] !== undefined && row[nameIdx] !== null
                    ? row[nameIdx].toString().trim()
                    : (exists ? exists.name : `Repuesto SKU ${sku}`);

                const category = catIdx !== -1 && row[catIdx] !== undefined && row[catIdx] !== null
                    ? row[catIdx].toString().trim()
                    : (exists ? exists.category : 'Repuestos de Motor');

                const cost = costIdx !== -1 && row[costIdx] !== undefined && row[costIdx] !== null
                    ? parseFloat(row[costIdx]) || 0
                    : (exists ? exists.cost : 0);

                const price = priceIdx !== -1 && row[priceIdx] !== undefined && row[priceIdx] !== null
                    ? parseFloat(row[priceIdx]) || 0
                    : (exists ? exists.price : 0);

                const priceWholesale = priceWholesaleIdx !== -1 && row[priceWholesaleIdx] !== undefined && row[priceWholesaleIdx] !== null
                    ? parseFloat(row[priceWholesaleIdx]) || 0
                    : (exists ? (exists.priceWholesale || exists.priceDiscount || 0) : 0);

                const isFractional = isFractionalIdx !== -1 && row[isFractionalIdx] !== undefined && row[isFractionalIdx] !== null
                    ? (row[isFractionalIdx].toString().toLowerCase().trim() === 'true' || row[isFractionalIdx].toString().toLowerCase().trim() === 'si' || row[isFractionalIdx] === 1 || row[isFractionalIdx] === '1')
                    : (exists ? (exists.isFractional || false) : false);

                const stock = stockIdx !== -1 && row[stockIdx] !== undefined && row[stockIdx] !== null
                    ? (isFractional ? (parseFloat(row[stockIdx]) || 0) : (parseInt(row[stockIdx]) || 0))
                    : (exists ? exists.stock : 0);

                const stockMin = minIdx !== -1 && row[minIdx] !== undefined && row[minIdx] !== null
                    ? (isFractional ? (parseFloat(row[minIdx]) || 0) : (parseInt(row[minIdx]) || 5))
                    : (exists ? exists.stockMin : 5);

                const stockWholesale = stockWholesaleIdx !== -1 && row[stockWholesaleIdx] !== undefined && row[stockWholesaleIdx] !== null
                    ? (isFractional ? (parseFloat(row[stockWholesaleIdx]) || 0) : (parseInt(row[stockWholesaleIdx]) || 0))
                    : (exists ? (exists.stockWholesale || 0) : 0);

                const stockMinWholesale = minWholesaleIdx !== -1 && row[minWholesaleIdx] !== undefined && row[minWholesaleIdx] !== null
                    ? (isFractional ? (parseFloat(row[minWholesaleIdx]) || 0) : (parseInt(row[minWholesaleIdx]) || 5))
                    : (exists ? (exists.stockMinWholesale || 5) : 5);

                tempExcelProducts.push({
                    sku, name, category, cost, price, priceWholesale, stock, stockMin, stockWholesale, stockMinWholesale, isFractional,
                    isNew: !exists,
                    existingProduct: exists || null
                });
            }

            if (tempExcelProducts.length === 0) {
                alert("No se encontraron registros de productos procesables en el archivo Excel.");
                return;
            }

            showExcelImportPreview();

        } catch (error) {
            console.error("Excel processing failed:", error);
            alert("Ocurrió un error al procesar el archivo Excel: " + error.message);
        } finally {
            e.target.value = '';
        }
    };
    reader.readAsArrayBuffer(file);
}

function renderExcelPreviewRows(filterText = '') {
    const tbody = document.getElementById('excel-preview-table-body');
    if (!tbody) return;
    const currency = state.settings.currency || '$';
    const q = filterText.toLowerCase().trim();

    const filtered = q
        ? tempExcelProducts.filter(p => p.sku.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q))
        : tempExcelProducts;

    const limit = q ? 200 : 80;
    const itemsToShow = filtered.slice(0, limit);

    let rowsHtml = '';
    itemsToShow.forEach(p => {
        const badgeClass = p.isNew ? 'badge-success' : 'badge-warning';
        const badgeText = p.isNew ? 'Nuevo' : 'Actualizar';
        const stockStyle = p.stock > 0 ? 'color: var(--success); font-weight: 800;' : 'color: var(--text-muted);';

        rowsHtml += `
            <tr>
                <td style="font-weight: 700;">${p.sku}</td>
                <td>${p.name}</td>
                <td>${p.category}</td>
                <td class="text-right">${currency}${p.cost.toFixed(2)}</td>
                <td class="text-right" style="font-weight: 700;">${currency}${p.price.toFixed(2)}</td>
                <td class="text-right">${currency}${p.priceWholesale.toFixed(2)}</td>
                <td class="text-center" style="${stockStyle}">${p.stock} L / ${p.stockWholesale || 0} M</td>
                <td><span class="badge ${badgeClass}">${badgeText}</span></td>
            </tr>
        `;
    });

    if (filtered.length > limit) {
        rowsHtml += `
            <tr>
                <td colspan="8" class="text-center text-muted" style="padding: 12px; font-weight: 600;">
                    ... y ${filtered.length - limit} productos más (usa el buscador para encontrar un repuesto específico) ...
                </td>
            </tr>
        `;
    } else if (filtered.length === 0) {
        rowsHtml += `
            <tr>
                <td colspan="8" class="text-center text-muted" style="padding: 20px;">
                    No se encontraron productos en la vista previa que coincidan con "${filterText}".
                </td>
            </tr>
        `;
    }

    tbody.innerHTML = rowsHtml;

    const countEl = document.getElementById('excel-preview-showing-count');
    if (countEl) {
        countEl.textContent = `Mostrando ${itemsToShow.length} de ${filtered.length} productos`;
    }
}

function showExcelImportPreview() {
    const totalCount = tempExcelProducts.length;
    const newCount = tempExcelProducts.filter(p => p.isNew).length;
    const updateCount = totalCount - newCount;
    const totalStock = tempExcelProducts.reduce((sum, p) => sum + (parseFloat(p.stock) || 0), 0);
    const withStockCount = tempExcelProducts.filter(p => (parseFloat(p.stock) || 0) > 0).length;

    const totalCountEl = document.getElementById('excel-total-count');
    if (totalCountEl) totalCountEl.textContent = totalCount;

    const newCountEl = document.getElementById('excel-new-count');
    if (newCountEl) newCountEl.textContent = newCount;

    const updateCountEl = document.getElementById('excel-update-count');
    if (updateCountEl) updateCountEl.textContent = updateCount;

    const stockTotalEl = document.getElementById('excel-stock-total');
    if (stockTotalEl) {
        stockTotalEl.innerHTML = `${totalStock.toLocaleString()} <span style="font-size: 13px; font-weight: 600; opacity: 0.85;">(${withStockCount} con stock)</span>`;
    }

    const searchInput = document.getElementById('excel-preview-search');
    if (searchInput) {
        searchInput.value = '';
        searchInput.oninput = (e) => renderExcelPreviewRows(e.target.value);
    }

    renderExcelPreviewRows('');

    if (window.lucide) lucide.createIcons();
    openModal('modal-excel-preview');
}

async function confirmExcelImport() {
    if (tempExcelProducts.length === 0) return;

    if (!(await requireInventoryAuth('Importar / actualizar productos desde Excel', { action: 'bulk', productName: 'Importación de Excel' }))) {
        return;
    }

    let created = 0;
    let updated = 0;

    tempExcelProducts.forEach(p => {
        if (p.isNew) {
            state.products.push({
                id: `p_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
                sku: p.sku,
                name: p.name,
                category: p.category,
                cost: p.cost,
                price: p.price,
                priceWholesale: p.priceWholesale,
                priceDiscount: p.priceWholesale, // mantener sincronizado
                stock: p.stock,
                stockMin: p.stockMin,
                stockWholesale: p.stockWholesale || 0,
                stockMinWholesale: p.stockMinWholesale || 5,
                isCombo: false,
                components: [],
                image: '',
                isFractional: p.isFractional || false,
                updatedAt: Date.now()
            });
            created++;
        } else {
            const prod = state.products.find(item => item.id === p.existingProduct.id);
            if (prod) {
                prod.name = p.name;
                prod.category = p.category;
                prod.cost = p.cost;
                prod.price = p.price;
                prod.priceWholesale = p.priceWholesale;
                prod.priceDiscount = p.priceWholesale; // mantener sincronizado
                if (!prod.isCombo) {
                    // Con talles/colores el stock local se edita por combinación en el producto
                    if (!productHasVariants(prod)) prod.stock = p.stock;
                    prod.stockWholesale = p.stockWholesale !== undefined ? p.stockWholesale : (prod.stockWholesale || 0);
                }
                prod.stockMin = p.stockMin;
                prod.stockMinWholesale = p.stockMinWholesale !== undefined ? p.stockMinWholesale : (prod.stockMinWholesale || 5);
                prod.isFractional = p.isFractional || false;
                prod.updatedAt = Date.now();
                updated++;
            }
        }
    });

    saveDatabase();
    closeModal('modal-excel-preview');

    // Refresh view
    inventoryPage = 1;
    renderInventory();
    playScanSound('success');

    alert(`Importación Masiva Completada:\n- ${created} productos nuevos creados.\n- ${updated} productos existentes actualizados.`);
    tempExcelProducts = [];
}

async function downloadExcelTemplate() {
    try {
        await ensureXLSX();
    } catch (err) {
        alert(err.message);
        return;
    }

    // Columns
    const headers = ['SKU', 'Nombre', 'Categoria', 'Costo', 'Precio Minorista', 'Precio Mayorista', 'Stock Local', 'Stock Minimo Local', 'Stock Mayorista', 'Stock Minimo Mayorista', 'Fraccionable'];

    // Sample items for motorcycle spare parts store
    const rows = [
        ['REP-FIL-NAF', 'Filtro de Nafta Universal Motocicleta', 'Repuestos de Motor', 150.00, 320.00, 280.00, 50, 10, 30, 5, 'NO'],
        ['REP-BUJ-NGK-D8EA', 'Bujía NGK D8EA (Motos 110cc-150cc)', 'Sistema Eléctrico', 420.00, 800.00, 700.00, 100, 15, 60, 8, 'NO'],
        ['REP-TRA-CAD-DID', 'Cadena DID 428H-118L Reforzada', 'Transmisión', 3500.00, 5900.00, 5200.00, 15, 5, 10, 2, 'NO'],
        ['LIQ-ACE-SUELTO', 'Aceite 2T Suelto (Lts)', 'Aceites', 900.00, 1500.00, 1300.00, 20.5, 5.0, 10.0, 2.0, 'SI']
    ];

    const data = [headers, ...rows];

    try {
        const worksheet = XLSX.utils.aoa_to_sheet(data);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Plantilla de Inventario');

        // Write file binary
        XLSX.writeFile(workbook, 'plantilla_inventario_dhmotopartes.xlsx');
        playScanSound('success');
    } catch (err) {
        console.error("Template generation failed:", err);
        alert("No se pudo generar la plantilla Excel: " + err.message);
    }
}

async function exportInventoryExcel() {
    if (state.products.length === 0) {
        alert("No hay productos en el inventario para exportar.");
        return;
    }
    
    try {
        await ensureXLSX();
    } catch (err) {
        alert(err.message);
        return;
    }
    
    // Headers
    const headers = ['SKU', 'Nombre', 'Categoria', 'Costo', 'Precio Minorista', 'Precio Mayorista', 'Stock Local', 'Stock Minimo Local', 'Stock Mayorista', 'Stock Minimo Mayorista', 'Fraccionable'];

    // Data Rows
    const rows = state.products.map(p => [
        p.sku,
        p.name,
        p.category,
        p.cost,
        p.price,
        p.priceWholesale || 0,
        p.stock,
        p.stockMin,
        p.stockWholesale || 0,
        p.stockMinWholesale || 5,
        p.isFractional ? 'SI' : 'NO'
    ]);

    const data = [headers, ...rows];

    try {
        const worksheet = XLSX.utils.aoa_to_sheet(data);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Inventario DHMotopartes');

        XLSX.writeFile(workbook, 'inventario_completo.xlsx');
        playScanSound('success');
    } catch (err) {
        console.error("Inventory export failed:", err);
        alert("Ocurrió un error al exportar el inventario a Excel: " + err.message);
    }
}

