/* ==========================================================================
   11. REPORTES Y MÉTRICAS COMERCIALES (REPORTS MODULE)
   ========================================================================== */

let currentReportsTab = 'top';
let cachedReportsData = {
    topProducts: [],
    categoryStats: {},
    paymentStats: {},
    totals: {
        totalSales: 0,
        totalCost: 0,
        grossProfit: 0,
        marginPercent: 0,
        transactionCount: 0,
        totalItemsCount: 0,
        avgTicket: 0
    },
    period: { start: '', end: '', category: '' }
};

function toLocalYMD(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatReportMoney(amount, currency = '$') {
    const num = Number(amount) || 0;
    return `${currency}${num.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function escapeReportHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Handle presets like Today, Yesterday, Last 7 Days, This Month, etc.
 */
function onReportsPresetChange(preset) {
    const startInput = document.getElementById('reports-filter-start');
    const endInput = document.getElementById('reports-filter-end');
    if (!startInput || !endInput) return;

    const now = new Date();
    let start = new Date(now);
    let end = new Date(now);

    switch (preset) {
        case 'today':
            break;
        case 'yesterday':
            start.setDate(start.getDate() - 1);
            end.setDate(end.getDate() - 1);
            break;
        case 'last7days':
            start.setDate(start.getDate() - 6);
            break;
        case 'thisMonth':
            start = new Date(now.getFullYear(), now.getMonth(), 1);
            break;
        case 'lastMonth':
            start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
            end = new Date(now.getFullYear(), now.getMonth(), 0);
            break;
        case 'thisYear':
            start = new Date(now.getFullYear(), 0, 1);
            break;
        case 'custom':
            return;
    }

    startInput.value = toLocalYMD(start);
    endInput.value = toLocalYMD(end);
    renderReports();
}

/**
 * Switch preset to custom when user edits date inputs directly
 */
function onReportsCustomDateChange() {
    const presetSelect = document.getElementById('reports-filter-preset');
    if (presetSelect) {
        presetSelect.value = 'custom';
    }
    renderReports();
}

/**
 * Switch tabs inside view-reportes
 */
function switchReportsTab(tab) {
    currentReportsTab = tab;

    const topBtn = document.getElementById('reports-tab-top-btn');
    const catBtn = document.getElementById('reports-tab-categories-btn');
    const payBtn = document.getElementById('reports-tab-payments-btn');

    const topCard = document.getElementById('reports-tab-top-card');
    const catCard = document.getElementById('reports-tab-categories-card');
    const payCard = document.getElementById('reports-tab-payments-card');

    if (topBtn) topBtn.classList.toggle('active-tab', tab === 'top');
    if (catBtn) catBtn.classList.toggle('active-tab', tab === 'categories');
    if (payBtn) payBtn.classList.toggle('active-tab', tab === 'payments');

    if (topCard) topCard.style.display = tab === 'top' ? 'block' : 'none';
    if (catCard) catCard.style.display = tab === 'categories' ? 'block' : 'none';
    if (payCard) payCard.style.display = tab === 'payments' ? 'block' : 'none';

    if (window.lucide) lucide.createIcons();
}

/**
 * Main render function for Reports & Metrics
 */
function renderReports() {
    const startInput = document.getElementById('reports-filter-start');
    const endInput = document.getElementById('reports-filter-end');
    const catSelect = document.getElementById('reports-filter-category');

    if (!startInput || !endInput) return;

    // Default dates if empty: last 7 days
    if (!startInput.value || !endInput.value) {
        const now = new Date();
        const weekAgo = new Date();
        weekAgo.setDate(weekAgo.getDate() - 6);

        startInput.value = toLocalYMD(weekAgo);
        endInput.value = toLocalYMD(now);
    }

    // Populate category dropdown if needed
    if (catSelect && catSelect.options.length <= 1 && state.settings && state.settings.categories) {
        const currentVal = catSelect.value;
        catSelect.innerHTML = '<option value="">Todas las categorías</option>';
        state.settings.categories.forEach(cat => {
            const opt = document.createElement('option');
            opt.value = cat;
            opt.textContent = cat;
            catSelect.appendChild(opt);
        });
        catSelect.value = currentVal;
    }

    const startDateStr = startInput.value;
    const endDateStr = endInput.value;
    const selectedCategory = catSelect ? catSelect.value : '';

    const startBound = new Date(startDateStr + 'T00:00:00');
    const endBound = new Date(endDateStr + 'T23:59:59.999');

    // Filter sales by date and status
    const completedSales = (state.sales || []).filter(s => {
        if (s.status !== 'completed') return false;
        const d = new Date(s.date);
        if (isNaN(d.getTime())) return false;
        return d >= startBound && d <= endBound;
    });

    let totalSales = 0;
    let totalCost = 0;
    let totalItemsCount = 0;
    let transactionCount = 0;

    const productMap = {};
    const categoryMap = {};
    const paymentMap = {};

    // Process completed sales
    completedSales.forEach(sale => {
        let saleMatchedRevenue = 0;
        let hasMatchedItem = false;

        // Process line items
        if (Array.isArray(sale.items)) {
            sale.items.forEach(item => {
                const prod = (state.products || []).find(p => p.id === item.id);
                const itemCat = (prod && prod.category) ? prod.category : (item.category || 'Sin Categoría');

                // If filtering by category, filter items
                if (selectedCategory && itemCat !== selectedCategory) {
                    return;
                }

                hasMatchedItem = true;
                const qty = Number(item.quantity) || 1;
                const price = Number(item.price) || 0;
                const cost = item.cost !== undefined ? Number(item.cost) : (prod && prod.cost !== undefined ? Number(prod.cost) : 0);

                const itemRevenue = price * qty;
                const itemCostTotal = cost * qty;
                const itemProfit = itemRevenue - itemCostTotal;

                saleMatchedRevenue += itemRevenue;
                totalSales += itemRevenue;
                totalCost += itemCostTotal;
                totalItemsCount += qty;

                // Aggregate by Product
                const prodKey = item.id || item.name;
                if (!productMap[prodKey]) {
                    productMap[prodKey] = {
                        id: item.id || '',
                        sku: (prod && prod.sku) ? prod.sku : '-',
                        name: item.name || (prod ? prod.name : 'Artículo'),
                        category: itemCat,
                        unitsSold: 0,
                        revenue: 0,
                        cost: 0,
                        profit: 0
                    };
                }
                productMap[prodKey].unitsSold += qty;
                productMap[prodKey].revenue += itemRevenue;
                productMap[prodKey].cost += itemCostTotal;
                productMap[prodKey].profit += itemProfit;

                // Aggregate by Category
                if (!categoryMap[itemCat]) {
                    categoryMap[itemCat] = {
                        category: itemCat,
                        unitsSold: 0,
                        revenue: 0,
                        cost: 0,
                        profit: 0
                    };
                }
                categoryMap[itemCat].unitsSold += qty;
                categoryMap[itemCat].revenue += itemRevenue;
                categoryMap[itemCat].cost += itemCostTotal;
                categoryMap[itemCat].profit += itemProfit;
            });
        }

        if (!selectedCategory || hasMatchedItem) {
            transactionCount += 1;
            const saleTotal = Number(sale.total) || saleMatchedRevenue;
            const paymentAmount = selectedCategory ? saleMatchedRevenue : saleTotal;
            const parts = typeof getSalePayments === 'function'
                ? getSalePayments(sale)
                : [{ method: sale.paymentMethod || 'cash', amount: saleTotal }];

            if (selectedCategory && saleTotal > 0 && parts.length > 1) {
                parts.forEach(p => {
                    const method = p.method || 'cash';
                    if (!paymentMap[method]) paymentMap[method] = { total: 0, count: 0 };
                    paymentMap[method].total += paymentAmount * (p.amount / saleTotal);
                    paymentMap[method].count += 1;
                });
            } else {
                parts.forEach(p => {
                    const method = p.method || 'cash';
                    if (!paymentMap[method]) paymentMap[method] = { total: 0, count: 0 };
                    paymentMap[method].total += parts.length > 1 ? p.amount : paymentAmount;
                    paymentMap[method].count += 1;
                });
            }
        }
    });

    const grossProfit = totalSales - totalCost;
    const marginPercent = totalSales > 0 ? (grossProfit / totalSales) * 100 : 0;
    const avgTicket = transactionCount > 0 ? (totalSales / transactionCount) : 0;

    // Sort products by units sold
    const topProducts = Object.values(productMap).sort((a, b) => b.unitsSold - a.unitsSold);
    const starProduct = topProducts.length > 0 ? topProducts[0] : null;

    // Save cache
    cachedReportsData = {
        topProducts,
        categoryStats: categoryMap,
        paymentStats: paymentMap,
        totals: {
            totalSales,
            totalCost,
            grossProfit,
            marginPercent,
            transactionCount,
            totalItemsCount,
            avgTicket
        },
        period: { start: startDateStr, end: endDateStr, category: selectedCategory }
    };

    const currency = (state.settings && state.settings.currency) || '$';

    // Update KPI Card Displays
    const metricSales = document.getElementById('report-metric-sales');
    const metricTxCount = document.getElementById('report-metric-tx-count');
    const metricCost = document.getElementById('report-metric-cost');
    const metricItems = document.getElementById('report-metric-items-count');
    const metricProfit = document.getElementById('report-metric-profit');
    const metricMargin = document.getElementById('report-metric-margin');
    const metricAvgTicket = document.getElementById('report-metric-avg-ticket');
    const metricStarProd = document.getElementById('report-metric-top-product');
    const metricStarSub = document.getElementById('report-metric-top-product-sub');

    if (metricSales) metricSales.textContent = formatReportMoney(totalSales, currency);
    if (metricTxCount) metricTxCount.innerHTML = `<i data-lucide="trending-up"></i> ${transactionCount} transacciones`;
    if (metricCost) metricCost.textContent = formatReportMoney(totalCost, currency);
    if (metricItems) metricItems.textContent = `${totalItemsCount} unidades vendidas`;
    if (metricProfit) {
        metricProfit.textContent = formatReportMoney(grossProfit, currency);
        metricProfit.style.color = grossProfit < 0 ? '#ef4444' : '';
    }
    if (metricMargin) metricMargin.textContent = `${marginPercent.toFixed(1)}%`;
    if (metricAvgTicket) metricAvgTicket.textContent = formatReportMoney(avgTicket, currency);

    if (metricStarProd) {
        metricStarProd.textContent = starProduct ? starProduct.name : 'Sin ventas';
        metricStarProd.title = starProduct ? starProduct.name : '';
    }
    if (metricStarSub) {
        metricStarSub.textContent = starProduct ? `${starProduct.unitsSold} unidades despachadas` : '0 unidades';
    }

    // Render Sub-Tables
    renderReportsTopTable(topProducts);
    renderReportsCategoriesTable(categoryMap, totalSales);
    renderReportsPaymentsTable(paymentMap, totalSales);

    if (window.lucide) lucide.createIcons();
}

/**
 * Render Top Products Table
 */
function renderReportsTopTable(products) {
    const tbody = document.getElementById('reports-top-table-body');
    const countSpan = document.getElementById('reports-top-showing-count');
    if (!tbody) return;

    const currency = (state.settings && state.settings.currency) || '$';
    const searchInput = document.getElementById('reports-search-products');
    const query = (searchInput ? searchInput.value : '').toLowerCase().trim();

    let filtered = products;
    if (query) {
        filtered = products.filter(p => 
            p.name.toLowerCase().includes(query) || 
            p.sku.toLowerCase().includes(query) ||
            p.category.toLowerCase().includes(query)
        );
    }

    if (countSpan) {
        countSpan.textContent = `Mostrando ${filtered.length} de ${products.length} repuestos`;
    }

    if (filtered.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="8" class="text-center text-muted" style="padding: 30px;">
                    <i data-lucide="inbox" style="width: 28px; height: 28px; opacity: 0.4; margin-bottom: 8px; display: block; margin-left: auto; margin-right: auto;"></i>
                    No se registraron ventas de repuestos en el período seleccionado.
                </td>
            </tr>
        `;
        if (window.lucide) lucide.createIcons();
        return;
    }

    const maxUnits = Math.max(...filtered.map(p => p.unitsSold), 1);

    let html = '';
    filtered.forEach((p, idx) => {
        const margin = p.revenue > 0 ? (p.profit / p.revenue) * 100 : 0;
        const progressPct = Math.min(100, Math.round((p.unitsSold / maxUnits) * 100));

        let rankBadge = `<span style="font-weight: 700; color: var(--text-muted);">${idx + 1}</span>`;
        if (idx === 0) {
            rankBadge = `<span class="badge" style="background: rgba(245, 158, 11, 0.2); color: #f59e0b; border: 1px solid rgba(245, 158, 11, 0.4); font-weight: 800;">🥇 1</span>`;
        } else if (idx === 1) {
            rankBadge = `<span class="badge" style="background: rgba(148, 163, 184, 0.2); color: #cbd5e1; border: 1px solid rgba(148, 163, 184, 0.4); font-weight: 800;">🥈 2</span>`;
        } else if (idx === 2) {
            rankBadge = `<span class="badge" style="background: rgba(217, 119, 6, 0.2); color: #d97706; border: 1px solid rgba(217, 119, 6, 0.4); font-weight: 800;">🥉 3</span>`;
        }

        html += `
            <tr>
                <td class="text-center">${rankBadge}</td>
                <td><code style="font-weight: 600; color: var(--primary); font-size: 12px;">${escapeReportHtml(p.sku)}</code></td>
                <td style="font-weight: 600;">${escapeReportHtml(p.name)}</td>
                <td><span class="badge badge-secondary" style="font-size: 11px;">${escapeReportHtml(p.category)}</span></td>
                <td class="text-center">
                    <div style="font-weight: 700; font-size: 14px;">${p.unitsSold}</div>
                    <div style="background: var(--border-color); height: 4px; border-radius: 2px; width: 60px; margin: 4px auto 0; overflow: hidden;">
                        <div style="background: var(--primary); height: 100%; width: ${progressPct}%;"></div>
                    </div>
                </td>
                <td class="text-right" style="font-weight: 700;">${formatReportMoney(p.revenue, currency)}</td>
                <td class="text-right" style="font-weight: 700; color: ${p.profit < 0 ? '#ef4444' : '#10b981'};">${formatReportMoney(p.profit, currency)}</td>
                <td class="text-center">
                    <span class="badge" style="background: ${margin >= 25 ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.15)'}; color: ${margin >= 25 ? '#10b981' : '#f59e0b'}; font-weight: 700;">
                        ${margin.toFixed(0)}%
                    </span>
                </td>
            </tr>
        `;
    });

    tbody.innerHTML = html;
    if (window.lucide) lucide.createIcons();
}

/**
 * Filter Top Table on input
 */
function filterReportsTopTable() {
    if (cachedReportsData && cachedReportsData.topProducts) {
        renderReportsTopTable(cachedReportsData.topProducts);
    }
}

/**
 * Render Categories Performance Table
 */
function renderReportsCategoriesTable(categoryMap, totalSales) {
    const tbody = document.getElementById('reports-categories-table-body');
    if (!tbody) return;

    const currency = (state.settings && state.settings.currency) || '$';
    const list = Object.values(categoryMap).sort((a, b) => b.revenue - a.revenue);

    if (list.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="7" class="text-center text-muted" style="padding: 30px;">
                    No se registran datos de categorías en este período.
                </td>
            </tr>
        `;
        return;
    }

    let html = '';
    list.forEach(c => {
        const margin = c.revenue > 0 ? (c.profit / c.revenue) * 100 : 0;
        const sharePct = totalSales > 0 ? (c.revenue / totalSales) * 100 : 0;

        html += `
            <tr>
                <td style="font-weight: 700;"><i data-lucide="tag" style="width: 13px; height: 13px; margin-right: 6px; color: var(--primary);"></i> ${escapeReportHtml(c.category)}</td>
                <td class="text-center" style="font-weight: 600;">${c.unitsSold} u.</td>
                <td class="text-right" style="font-weight: 700;">${formatReportMoney(c.revenue, currency)}</td>
                <td class="text-right text-muted">${formatReportMoney(c.cost, currency)}</td>
                <td class="text-right" style="font-weight: 700; color: ${c.profit < 0 ? '#ef4444' : '#10b981'};">${formatReportMoney(c.profit, currency)}</td>
                <td class="text-center">
                    <span class="badge" style="background: ${margin >= 25 ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.15)'}; color: ${margin >= 25 ? '#10b981' : '#f59e0b'}; font-weight: 700;">
                        ${margin.toFixed(1)}%
                    </span>
                </td>
                <td>
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <div style="flex: 1; background: var(--border-color); height: 8px; border-radius: 4px; overflow: hidden;">
                            <div style="background: linear-gradient(90deg, var(--primary), #10b981); height: 100%; width: ${Math.min(100, sharePct.toFixed(1))}%;"></div>
                        </div>
                        <span style="font-size: 12px; font-weight: 700; min-width: 45px; text-align: right;">${sharePct.toFixed(1)}%</span>
                    </div>
                </td>
            </tr>
        `;
    });

    tbody.innerHTML = html;
    if (window.lucide) lucide.createIcons();
}

/**
 * Render Payment Methods Breakdown Table
 */
function renderReportsPaymentsTable(paymentMap, totalSales) {
    const tbody = document.getElementById('reports-payments-table-body');
    if (!tbody) return;

    const currency = (state.settings && state.settings.currency) || '$';
    const list = Object.keys(paymentMap).map(k => ({
        method: k,
        label: typeof getPaymentMethodLabel === 'function' ? getPaymentMethodLabel(k) : k,
        total: paymentMap[k].total,
        count: paymentMap[k].count
    })).sort((a, b) => b.total - a.total);

    if (list.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="5" class="text-center text-muted" style="padding: 30px;">
                    No se registran cobros en este período.
                </td>
            </tr>
        `;
        return;
    }

    let html = '';
    list.forEach(p => {
        const sharePct = totalSales > 0 ? (p.total / totalSales) * 100 : 0;
        const avg = p.count > 0 ? (p.total / p.count) : 0;

        let icon = 'credit-card';
        if (p.method === 'cash') icon = 'banknote';
        else if (p.method === 'transfer') icon = 'arrow-left-right';
        else if (p.method === 'mercadopago' || p.method === 'mp') icon = 'smartphone';
        else if (p.method === 'credit') icon = 'file-text';

        html += `
            <tr>
                <td style="font-weight: 700;">
                    <i data-lucide="${icon}" style="width: 15px; height: 15px; margin-right: 8px; vertical-align: middle; color: var(--primary);"></i>
                    ${escapeReportHtml(p.label)}
                </td>
                <td class="text-center" style="font-weight: 600;">${p.count} pagos</td>
                <td class="text-right" style="font-weight: 700;">${formatReportMoney(p.total, currency)}</td>
                <td class="text-right text-muted">${formatReportMoney(avg, currency)}</td>
                <td>
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <div style="flex: 1; background: var(--border-color); height: 8px; border-radius: 4px; overflow: hidden;">
                            <div style="background: var(--primary); height: 100%; width: ${Math.min(100, sharePct.toFixed(1))}%;"></div>
                        </div>
                        <span style="font-size: 12px; font-weight: 700; min-width: 45px; text-align: right;">${sharePct.toFixed(1)}%</span>
                    </div>
                </td>
            </tr>
        `;
    });

    tbody.innerHTML = html;
    if (window.lucide) lucide.createIcons();
}

/**
 * Multi-Sheet Excel Exporter
 */
async function exportReportsToExcel() {
    if (typeof ensureXLSX === 'function') {
        try {
            await ensureXLSX();
        } catch (err) {
            alert(err.message || "No se pudo cargar el módulo de exportación a Excel.");
            return;
        }
    }

    if (typeof XLSX === 'undefined') {
        alert("La librería de exportación a Excel no está disponible.");
        return;
    }

    const data = cachedReportsData;
    if (!data || !data.totals) {
        alert("No hay información calculada para exportar. Haz clic en 'Actualizar' primero.");
        return;
    }

    try {
        const wb = XLSX.utils.book_new();
        const currency = (state.settings && state.settings.currency) || '$';
        const storeName = (state.settings && state.settings.storeName) || 'DHMotopartes';

        // 1. SHEET: Resumen Ejecutivo
        const summaryRows = [
            ['DHMOTOPARTES - REPORTE COMERCIAL EJECUTIVO'],
            [`Comercio / Tienda:`, storeName],
            [`Período Analizado:`, `Desde ${data.period.start} hasta ${data.period.end}`],
            [`Categoría Filtrada:`, data.period.category || 'Todas'],
            [`Fecha de Generación:`, new Date().toLocaleString('es-AR')],
            [],
            ['INDICADOR CLAVE (KPI)', 'VALOR', 'DETALLE'],
            ['Facturación Total', data.totals.totalSales, `${currency}`],
            ['Costo Total de Mercadería', data.totals.totalCost, `${currency}`],
            ['Ganancia Bruta Estimada', data.totals.grossProfit, `${currency}`],
            ['Margen de Rentabilidad Promedio', `${data.totals.marginPercent.toFixed(2)}%`, 'Sobre facturación'],
            ['Cantidad de Transacciones', data.totals.transactionCount, 'Operaciones'],
            ['Total Unidades Vendidas', data.totals.totalItemsCount, 'Artículos'],
            ['Ticket Promedio', data.totals.avgTicket, `${currency} por cliente`]
        ];
        const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
        XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumen Ejecutivo');

        // 2. SHEET: Top Repuestos
        const topHeaders = ['Ranking', 'SKU', 'Nombre del Repuesto', 'Categoría', 'Unidades Vendidas', 'Facturación ($)', 'Costo Total ($)', 'Ganancia Estimada ($)', 'Margen (%)'];
        const topRows = data.topProducts.map((p, idx) => {
            const margin = p.revenue > 0 ? (p.profit / p.revenue) * 100 : 0;
            return [
                idx + 1,
                p.sku,
                p.name,
                p.category,
                p.unitsSold,
                p.revenue,
                p.cost,
                p.profit,
                Number(margin.toFixed(2))
            ];
        });
        const wsTop = XLSX.utils.aoa_to_sheet([topHeaders, ...topRows]);
        XLSX.utils.book_append_sheet(wb, wsTop, 'Top Repuestos');

        // 3. SHEET: Rentabilidad por Categoría
        const catHeaders = ['Categoría', 'Unidades Vendidas', 'Facturación Total ($)', 'Costo Total ($)', 'Ganancia Neta ($)', 'Margen Promedio (%)', '% de Participación'];
        const catRows = Object.values(data.categoryStats).sort((a, b) => b.revenue - a.revenue).map(c => {
            const margin = c.revenue > 0 ? (c.profit / c.revenue) * 100 : 0;
            const share = data.totals.totalSales > 0 ? (c.revenue / data.totals.totalSales) * 100 : 0;
            return [
                c.category,
                c.unitsSold,
                c.revenue,
                c.cost,
                c.profit,
                Number(margin.toFixed(2)),
                Number(share.toFixed(2))
            ];
        });
        const wsCat = XLSX.utils.aoa_to_sheet([catHeaders, ...catRows]);
        XLSX.utils.book_append_sheet(wb, wsCat, 'Por Categoría');

        // 4. SHEET: Métodos de Pago
        const payHeaders = ['Método de Pago', 'Cantidad de Operaciones', 'Total Cobrado ($)', 'Ticket Promedio ($)', '% Participación'];
        const payRows = Object.keys(data.paymentStats).map(k => {
            const item = data.paymentStats[k];
            const label = typeof getPaymentMethodLabel === 'function' ? getPaymentMethodLabel(k) : k;
            const avg = item.count > 0 ? item.total / item.count : 0;
            const share = data.totals.totalSales > 0 ? (item.total / data.totals.totalSales) * 100 : 0;
            return [
                label,
                item.count,
                item.total,
                Number(avg.toFixed(2)),
                Number(share.toFixed(2))
            ];
        });
        const wsPay = XLSX.utils.aoa_to_sheet([payHeaders, ...payRows]);
        XLSX.utils.book_append_sheet(wb, wsPay, 'Métodos de Pago');

        // Download Excel File
        const fileName = `reporte_comercial_dhmotopartes_${data.period.start}_al_${data.period.end}.xlsx`;
        XLSX.writeFile(wb, fileName);

        if (typeof playScanSound === 'function') {
            playScanSound('success');
        }
    } catch (err) {
        console.error("Error exporting reports to excel:", err);
        alert("Ocurrió un error al exportar el reporte a Excel: " + err.message);
    }
}

// Global window exposure for inline HTML events
window.onReportsPresetChange = onReportsPresetChange;
window.onReportsCustomDateChange = onReportsCustomDateChange;
window.switchReportsTab = switchReportsTab;
window.renderReports = renderReports;
window.filterReportsTopTable = filterReportsTopTable;
window.exportReportsToExcel = exportReportsToExcel;

