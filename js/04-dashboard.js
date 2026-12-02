/* ==========================================================================
   1. DASHBOARD VIEW CONTROLLER
   ========================================================================== */
function renderDashboard() {
    if (currentUserRole === 'saas_admin') {
        const standardContent = document.getElementById('standard-dashboard-content');
        if (standardContent) standardContent.style.display = 'none';
        const saasPanel = document.getElementById('saas-dashboard-panel');
        if (saasPanel) saasPanel.style.display = 'block';
        renderSaasDashboard();
        return;
    } else {
        const standardContent = document.getElementById('standard-dashboard-content');
        if (standardContent) standardContent.style.display = 'block';
        const saasPanel = document.getElementById('saas-dashboard-panel');
        if (saasPanel) saasPanel.style.display = 'none';
    }

    // Calculate dashboard statistics
    const today = new Date().toDateString();

    // Filter completed sales today
    const salesToday = state.sales.filter(s => s.status === 'completed' && new Date(s.date).toDateString() === today);
    const totalTodaySales = salesToday.reduce((sum, s) => sum + s.total, 0);
    const profitToday = salesToday.reduce((sum, s) => {
        // Calculate cost of items sold
        let costOfSale = 0;
        s.items.forEach(item => {
            const prod = state.products.find(p => p.id === item.id);
            const cost = prod ? prod.cost : 0;
            costOfSale += cost * item.quantity;
        });
        return sum + (s.total - costOfSale - s.tax); // profit equals total minus cost minus tax
    }, 0);

    document.getElementById('metric-today-sales').textContent = `${state.settings.currency}${totalTodaySales.toFixed(2)}`;
    document.getElementById('metric-sales-count').innerHTML = `<i data-lucide="trending-up"></i> ${salesToday.length} transacciones`;
    document.getElementById('metric-today-profit').textContent = `${state.settings.currency}${Math.max(0, profitToday).toFixed(2)}`;

    const profitMargin = totalTodaySales > 0 ? (profitToday / totalTodaySales) * 100 : 0;
    document.getElementById('metric-profit-margin').textContent = `${profitMargin.toFixed(0)}% Margen prom.`;

    // Total products and stocks
    const totalProducts = state.products.length;
    const totalStockQty = state.products.reduce((sum, p) => sum + p.stock, 0);
    const totalStockWholesaleQty = state.products.reduce((sum, p) => sum + (p.stockWholesale || 0), 0);
    document.getElementById('metric-total-products').textContent = totalProducts;
    document.getElementById('metric-total-stock').textContent = `${totalStockQty} Loc. / ${totalStockWholesaleQty} May.`;

    // Low stock warnings
    const lowStockList = [];
    state.products.forEach(p => {
        const isLocLow = p.stock <= p.stockMin;
        const wholesMin = p.stockMinWholesale !== undefined ? p.stockMinWholesale : 5;
        const isWholesLow = (p.stockWholesale || 0) <= wholesMin;

        if (isLocLow || isWholesLow) {
            let detail = '';
            let isCrit = false;
            if (isLocLow && isWholesLow) {
                detail = `L: ${p.stock} | M: ${p.stockWholesale || 0}`;
                isCrit = p.stock === 0 || (p.stockWholesale || 0) === 0;
            } else if (isLocLow) {
                detail = `Local: ${p.stock}`;
                isCrit = p.stock === 0;
            } else {
                detail = `Mayorista: ${p.stockWholesale || 0}`;
                isCrit = (p.stockWholesale || 0) === 0;
            }
            lowStockList.push({
                product: p,
                detail: detail,
                isCritical: isCrit
            });
        }
    });

    const lowStockCount = lowStockList.length;
    document.getElementById('metric-low-stock-count').textContent = lowStockCount;

    const alertIconEl = document.getElementById('metric-stock-alert-icon');
    if (lowStockCount > 0) {
        alertIconEl.className = "metric-icon bg-amber status-dot pulse";
    } else {
        alertIconEl.className = "metric-icon bg-amber";
    }

    // Render Dashboard Stock Alert List
    const lowStockContainer = document.getElementById('dashboard-low-stock-list');
    if (lowStockCount === 0) {
        lowStockContainer.innerHTML = `
            <div class="empty-state-small">
                <i data-lucide="check-circle" class="text-success"></i>
                <p>Nivel de stock óptimo en todos los artículos.</p>
            </div>
        `;
    } else {
        let listHtml = '';
        // Display top 4 low stock items
        lowStockList.slice(0, 4).forEach(item => {
            const p = item.product;
            const stockColor = item.isCritical ? 'text-danger' : 'text-warning';
            listHtml += `
                <div class="feed-item">
                    <div class="feed-item-left">
                        <div class="feed-item-icon bg-amber" style="color: #f59e0b;">
                            <i data-lucide="alert-circle" style="width:14px; height:14px;"></i>
                        </div>
                        <div>
                            <p class="feed-item-title">${p.name}</p>
                            <p class="feed-item-subtext">SKU: ${p.sku}</p>
                        </div>
                    </div>
                    <div class="feed-item-right" style="text-align: right;">
                        <span class="feed-item-value ${stockColor}" style="font-size: 13px; font-weight: 600;">${item.detail}</span>
                    </div>
                </div>
            `;
        });
        lowStockContainer.innerHTML = listHtml;
    }

    // Render Recent Sales on Dashboard
    const recentSalesContainer = document.getElementById('dashboard-recent-sales');
    // completed sales, sorted desc by date
    const completedSales = state.sales.filter(s => s.status === 'completed')
        .sort((a, b) => new Date(b.date) - new Date(a.date));

    if (completedSales.length === 0) {
        recentSalesContainer.innerHTML = `
            <div class="empty-state-small">
                <i data-lucide="info"></i>
                <p>No se registran ventas realizadas.</p>
            </div>
        `;
    } else {
        let listHtml = '';
        completedSales.slice(0, 4).forEach(s => {
            const itemsCount = s.items.reduce((sum, item) => sum + item.quantity, 0);
            listHtml += `
                <div class="feed-item cursor-pointer" onclick="viewSaleDetail('${s.id}')">
                    <div class="feed-item-left">
                        <div class="feed-item-icon bg-emerald" style="color: #10b981;">
                            <i data-lucide="check" style="width:14px; height:14px;"></i>
                        </div>
                        <div>
                            <p class="feed-item-title">${s.id}</p>
                            <p class="feed-item-subtext">${s.customerName || 'Consumidor Final'} | ${itemsCount} art.</p>
                        </div>
                    </div>
                    <div class="feed-item-right">
                        <span class="feed-item-value">${state.settings.currency}${s.total.toFixed(2)}</span>
                        <p class="feed-item-subtext">${new Date(s.date).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</p>
                    </div>
                </div>
            `;
        });
        recentSalesContainer.innerHTML = listHtml;
    }

    renderSalesChartContainer();

    if (window.lucide) lucide.createIcons();
}

function renderSalesChartContainer() {
    // Generate data for last 7 days (today back to 6 days ago)
    const today = new Date();
    const daysWeek = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    const chartData = [];

    for (let i = 6; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(today.getDate() - i);

        // Sum completed sales for this date
        const dateStr = d.toDateString();
        const dailyTotal = state.sales
            .filter(s => s.status === 'completed' && new Date(s.date).toDateString() === dateStr)
            .reduce((sum, s) => sum + s.total, 0);

        chartData.push({
            date: daysWeek[d.getDay()],
            total: dailyTotal
        });
    }

    renderSalesChart('sales-chart-container', chartData, state.settings.currency);
}

async function renderSaasDashboard() {
    const select = document.getElementById('saas-store-select');
    if (!select) return;

    // Show empty state for dashboard metrics/charts initially
    const metricsGrid = document.getElementById('saas-metrics-grid');
    if (metricsGrid) metricsGrid.style.display = 'none';
    const chartLayout = document.getElementById('saas-chart-layout');
    if (chartLayout) chartLayout.style.display = 'none';
    const emptyState = document.getElementById('saas-dash-empty');
    if (emptyState) emptyState.style.display = 'flex';

    select.innerHTML = '<option value="">— Cargando negocios... —</option>';

    try {
        let stores = [];
        const session = supabaseClient ? (await supabaseClient.auth.getSession()).data.session : null;
        if (supabaseInitialized && session) {
            const { data, error } = await supabaseClient
                .from('stores')
                .select('id, name')
                .order('name', { ascending: true });

            if (error) throw error;
            stores = data;
        } else {
            // Local mode fallback
            stores = [
                { id: "demo-local-1", name: "DHMotopartes (Casa Central)" },
                { id: "demo-local-2", name: "Repuestos El Rayo (Sucursal)" }
            ];
        }

        select.innerHTML = '<option value="">— Seleccionar Negocio —</option>';
        if (stores && stores.length > 0) {
            stores.forEach(s => {
                const opt = document.createElement('option');
                opt.value = s.id;
                opt.textContent = s.name;
                select.appendChild(opt);
            });
        } else {
            select.innerHTML = '<option value="">— No hay negocios registrados —</option>';
        }
    } catch (err) {
        console.error("Error al cargar negocios para el dashboard SaaS:", err);
        select.innerHTML = '<option value="">— Error al cargar negocios —</option>';
    }
}



async function onSaasStoreSelected(storeId) {
    const metricsGrid = document.getElementById('saas-metrics-grid');
    const chartLayout = document.getElementById('saas-chart-layout');
    const emptyState = document.getElementById('saas-dash-empty');

    if (!storeId) {
        if (metricsGrid) metricsGrid.style.display = 'none';
        if (chartLayout) chartLayout.style.display = 'none';
        if (emptyState) emptyState.style.display = 'flex';
        activeSaasStoreSettings = null;
        applyBrandSettings();
        return;
    }

    if (emptyState) emptyState.style.display = 'none';
    
    try {
        let storeState = {};
        const session = supabaseClient ? (await supabaseClient.auth.getSession()).data.session : null;
        if (supabaseInitialized && session && !storeId.startsWith('demo-local')) {
            // Fetch the selected store's state from Supabase
            const { data, error } = await supabaseClient
                .from('store_states')
                .select('state')
                .eq('store_id', storeId)
                .single();

            if (error) throw error;
            storeState = (data && data.state) ? data.state : {};
        } else {
            // Local mode / demo fallback
            storeState = JSON.parse(JSON.stringify(state)); // deep copy of local state
            if (storeId === "demo-local-2") {
                // Tweak it slightly so it looks different for the other store
                storeState.sales = storeState.sales.map(s => {
                    const newS = {...s};
                    newS.total = s.total * 1.5;
                    return newS;
                });
            }
        }

        activeSaasStoreSettings = storeState.settings || {};
        applyBrandSettings();

        const sales = Array.isArray(storeState.sales) ? storeState.sales : [];
        const products = Array.isArray(storeState.products) ? storeState.products : [];
        const settings = storeState.settings || {};
        const currency = settings.currency || '$';

        // Calculate statistics (identical to standard dashboard)
        const today = new Date().toDateString();

        // Filter completed sales today
        const salesToday = sales.filter(s => s.status === 'completed' && new Date(s.date).toDateString() === today);
        const totalTodaySales = salesToday.reduce((sum, s) => sum + s.total, 0);
        const profitToday = salesToday.reduce((sum, s) => {
            let costOfSale = 0;
            s.items.forEach(item => {
                const prod = products.find(p => p.id === item.id);
                const cost = prod ? prod.cost : 0;
                costOfSale += cost * item.quantity;
            });
            return sum + (s.total - costOfSale - s.tax);
        }, 0);

        document.getElementById('saas-metric-today-sales').textContent = `${currency}${totalTodaySales.toFixed(2)}`;
        document.getElementById('saas-metric-sales-count').innerHTML = `<i data-lucide="trending-up"></i> ${salesToday.length} transacciones`;
        document.getElementById('saas-metric-today-profit').textContent = `${currency}${Math.max(0, profitToday).toFixed(2)}`;

        const profitMargin = totalTodaySales > 0 ? (profitToday / totalTodaySales) * 100 : 0;
        document.getElementById('saas-metric-profit-margin').textContent = `${profitMargin.toFixed(0)}% Margen prom.`;

        // Total products and stocks
        const totalProducts = products.length;
        const totalStockQty = products.reduce((sum, p) => sum + p.stock, 0);
        const totalStockWholesaleQty = products.reduce((sum, p) => sum + (p.stockWholesale || 0), 0);
        document.getElementById('saas-metric-total-products').textContent = totalProducts;
        document.getElementById('saas-metric-total-stock').textContent = `${totalStockQty} Loc. / ${totalStockWholesaleQty} May.`;

        // Low stock warnings
        const lowStockList = [];
        products.forEach(p => {
            const isLocLow = p.stock <= p.stockMin;
            const wholesMin = p.stockMinWholesale !== undefined ? p.stockMinWholesale : 5;
            const isWholesLow = (p.stockWholesale || 0) <= wholesMin;

            if (isLocLow || isWholesLow) {
                let detail = '';
                let isCrit = false;
                if (isLocLow && isWholesLow) {
                    detail = `L: ${p.stock} | M: ${p.stockWholesale || 0}`;
                    isCrit = p.stock === 0 || (p.stockWholesale || 0) === 0;
                } else if (isLocLow) {
                    detail = `Local: ${p.stock}`;
                    isCrit = p.stock === 0;
                } else {
                    detail = `Mayorista: ${p.stockWholesale || 0}`;
                    isCrit = (p.stockWholesale || 0) === 0;
                }
                lowStockList.push({
                    product: p,
                    detail: detail,
                    isCritical: isCrit
                });
            }
        });

        const lowStockCount = lowStockList.length;
        document.getElementById('saas-metric-low-stock-count').textContent = lowStockCount;

        const alertIconEl = document.getElementById('saas-metric-stock-alert-icon');
        if (alertIconEl) {
            if (lowStockCount > 0) {
                alertIconEl.className = "metric-icon bg-amber status-dot pulse";
            } else {
                alertIconEl.className = "metric-icon bg-amber";
            }
        }

        // Render Low Stock Alert List
        const lowStockContainer = document.getElementById('saas-dashboard-low-stock-list');
        if (lowStockContainer) {
            if (lowStockCount === 0) {
                lowStockContainer.innerHTML = `
                    <div class="empty-state-small">
                        <i data-lucide="check-circle" class="text-success"></i>
                        <p>Stock óptimo en todos los repuestos.</p>
                    </div>
                `;
            } else {
                let listHtml = '';
                lowStockList.slice(0, 4).forEach(item => {
                    const p = item.product;
                    const stockColor = item.isCritical ? 'text-danger' : 'text-warning';
                    listHtml += `
                        <div class="feed-item">
                            <div class="feed-item-left">
                                <div class="feed-item-icon bg-amber" style="color: #f59e0b;">
                                    <i data-lucide="alert-circle" style="width:14px; height:14px;"></i>
                                </div>
                                <div>
                                    <p class="feed-item-title">${p.name}</p>
                                    <p class="feed-item-subtext">SKU: ${p.sku}</p>
                                </div>
                            </div>
                            <div class="feed-item-right" style="text-align: right;">
                                <span class="feed-item-value ${stockColor}" style="font-size: 13px; font-weight: 600;">${item.detail}</span>
                            </div>
                        </div>
                    `;
                });
                lowStockContainer.innerHTML = listHtml;
            }
        }

        // Render Chart Data (last 7 days)
        const chartData = [];
        const daysWeek = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
        const dateToday = new Date();
        for (let i = 6; i >= 0; i--) {
            const d = new Date(dateToday);
            d.setDate(dateToday.getDate() - i);
            const dateStr = d.toDateString();
            const dailyTotal = sales
                .filter(s => s.status === 'completed' && new Date(s.date).toDateString() === dateStr)
                .reduce((sum, s) => sum + s.total, 0);

            chartData.push({
                date: daysWeek[d.getDay()],
                total: dailyTotal
            });
        }

        // Render sales chart
        const chartContainer = document.getElementById('saas-sales-chart-container');
        if (chartContainer) {
            chartContainer.innerHTML = '';
            renderSalesChart('saas-sales-chart-container', chartData, currency);
        }

        // Render Recent Sales (top 4 completed)
        const recentSalesContainer = document.getElementById('saas-recent-sales-list');
        if (recentSalesContainer) {
            const completedSales = sales.filter(s => s.status === 'completed')
                .sort((a, b) => new Date(b.date) - new Date(a.date));

            if (completedSales.length === 0) {
                recentSalesContainer.innerHTML = `
                    <div class="empty-state-small">
                        <i data-lucide="info"></i>
                        <p>No se registran ventas realizadas.</p>
                    </div>
                `;
            } else {
                let listHtml = '';
                completedSales.slice(0, 4).forEach(s => {
                    const itemsCount = s.items.reduce((sum, item) => sum + item.quantity, 0);
                    listHtml += `
                        <div class="feed-item">
                            <div class="feed-item-left">
                                <div class="feed-item-icon bg-success" style="color: var(--text-success);">
                                    <i data-lucide="shopping-bag" style="width:14px; height:14px;"></i>
                                </div>
                                <div>
                                    <p class="feed-item-title">Venta #${s.id.toString().slice(-6)}</p>
                                    <p class="feed-item-subtext">${s.customerName || 'Consumidor Final'} | ${itemsCount} art.</p>
                                </div>
                            </div>
                            <div class="feed-item-right">
                                <span class="feed-item-value text-success">+${currency}${s.total.toFixed(2)}</span>
                                <p class="feed-item-subtext">${new Date(s.date).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</p>
                            </div>
                        </div>
                    `;
                });
                recentSalesContainer.innerHTML = listHtml;
            }
        }

        if (window.lucide) lucide.createIcons();

        // Show layouts
        if (metricsGrid) metricsGrid.style.display = 'grid';
        if (chartLayout) chartLayout.style.display = 'grid';

    } catch (err) {
        console.error("Error al cargar detalles de negocio:", err);
        alert("Error al cargar la información del negocio seleccionado: " + err.message);
    }
}

// Expose globally for inline events
window.onSaasStoreSelected = onSaasStoreSelected;
window.renderSaasDashboard = renderSaasDashboard;

