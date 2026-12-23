/* ==========================================================================
   7. CAJA (CASH CONTROL) & SHIFT CLOSURE VIEW CONTROLLER
   ========================================================================== */
let activeCajaTab = 'movements'; // 'movements' | 'closures'
let closuresPage = 1;
let currentCashScope = 'local'; // 'local' | 'wholesale' | 'all'

window.setCashScope = function(scope) {
    currentCashScope = scope;
    const btnLocal = document.getElementById('caja-scope-local-btn');
    const btnWholesale = document.getElementById('caja-scope-wholesale-btn');
    const btnAll = document.getElementById('caja-scope-all-btn');

    if (btnLocal) {
        if (scope === 'local') {
            btnLocal.className = 'btn btn-sm';
            btnLocal.style.background = '#10b981';
            btnLocal.style.color = '#ffffff';
            btnLocal.style.border = '1px solid #10b981';
        } else {
            btnLocal.className = 'btn btn-secondary btn-sm';
            btnLocal.style.background = '';
            btnLocal.style.color = '';
            btnLocal.style.border = '';
        }
    }
    if (btnWholesale) {
        if (scope === 'wholesale') {
            btnWholesale.className = 'btn btn-sm';
            btnWholesale.style.background = '#8b5cf6';
            btnWholesale.style.color = '#ffffff';
            btnWholesale.style.border = '1px solid #8b5cf6';
        } else {
            btnWholesale.className = 'btn btn-secondary btn-sm';
            btnWholesale.style.background = '';
            btnWholesale.style.color = '';
            btnWholesale.style.border = '';
        }
    }
    if (btnAll) {
        if (scope === 'all') {
            btnAll.className = 'btn btn-sm';
            btnAll.style.background = '#2563eb';
            btnAll.style.color = '#ffffff';
            btnAll.style.border = '1px solid #2563eb';
        } else {
            btnAll.className = 'btn btn-secondary btn-sm';
            btnAll.style.background = '';
            btnAll.style.color = '';
            btnAll.style.border = '';
        }
    }

    cajaPage = 1;
    renderCaja();
};

function roundCashAmount(val) {
    return Math.round((Number(val) || 0) * 100) / 100;
}

function getLastClosure(cajaType = null) {
    if (!state.cashClosures || state.cashClosures.length === 0) return null;
    const sorted = [...state.cashClosures].sort((a, b) => new Date(b.date) - new Date(a.date));
    if (!cajaType || cajaType === 'all') {
        return sorted[0];
    }
    if (cajaType === 'wholesale') {
        return sorted.find(c => c.cajaType === 'wholesale') || null;
    }
    // cajaType === 'local' (default or legacy closures without cajaType)
    return sorted.find(c => (c.cajaType || 'local') === 'local') || null;
}

function getShiftMetrics(cajaType = currentCashScope) {
    const currency = state.settings.currency || '$';

    if (cajaType === 'all') {
        const localM = getShiftMetrics('local');
        const wholesaleM = getShiftMetrics('wholesale');

        const initialBalance = roundCashAmount(localM.initialBalance + wholesaleM.initialBalance);
        const cashSales = roundCashAmount(localM.cashSales + wholesaleM.cashSales);
        const cashSalesCount = localM.cashSalesCount + wholesaleM.cashSalesCount;
        const transferSales = roundCashAmount(localM.transferSales + wholesaleM.transferSales);
        const transferSalesCount = localM.transferSalesCount + wholesaleM.transferSalesCount;
        const mpSales = roundCashAmount(localM.mpSales + wholesaleM.mpSales);
        const mpSalesCount = localM.mpSalesCount + wholesaleM.mpSalesCount;
        const cardSales = roundCashAmount(localM.cardSales + wholesaleM.cardSales);
        const cardSalesCount = localM.cardSalesCount + wholesaleM.cardSalesCount;
        const creditSales = roundCashAmount(localM.creditSales + wholesaleM.creditSales);
        const creditSalesCount = localM.creditSalesCount + wholesaleM.creditSalesCount;
        const digitalTotal = roundCashAmount(localM.digitalTotal + wholesaleM.digitalTotal);
        const otherSales = roundCashAmount(localM.otherSales + wholesaleM.otherSales);
        const grandTotal = roundCashAmount(localM.grandTotal + wholesaleM.grandTotal);
        const inflowsTotal = roundCashAmount(localM.inflowsTotal + wholesaleM.inflowsTotal);
        const inflowsCount = localM.inflowsCount + wholesaleM.inflowsCount;
        const outflowsTotal = roundCashAmount(localM.outflowsTotal + wholesaleM.outflowsTotal);
        const outflowsCount = localM.outflowsCount + wholesaleM.outflowsCount;
        const voidsTotal = roundCashAmount(localM.voidsTotal + wholesaleM.voidsTotal);
        const expectedCash = roundCashAmount(localM.expectedCash + wholesaleM.expectedCash);

        const shiftMovements = [...localM.shiftMovements, ...wholesaleM.shiftMovements].sort((a, b) => new Date(b.date) - new Date(a.date));
        const shiftSales = [...localM.shiftSales, ...wholesaleM.shiftSales].sort((a, b) => new Date(b.date) - new Date(a.date));

        return {
            currency,
            cajaType: 'all',
            cajaTitle: 'Consolidado (Local + Mayorista)',
            lastClosure: getLastClosure('all'),
            shiftStartIso: null,
            shiftStartFormatted: `Local: ${localM.shiftStartFormatted} | Mayorista: ${wholesaleM.shiftStartFormatted}`,
            initialBalance,
            cashSales,
            cashSalesCount,
            transferSales,
            transferSalesCount,
            mpSales,
            mpSalesCount,
            cardSales,
            cardSalesCount,
            creditSales,
            creditSalesCount,
            digitalTotal,
            otherSales,
            grandTotal,
            inflowsTotal,
            inflowsCount,
            outflowsTotal,
            outflowsCount,
            voidsTotal,
            expectedCash,
            shiftMovements,
            shiftSales
        };
    }

    const targetType = cajaType === 'wholesale' ? 'wholesale' : 'local';
    const lastClosure = getLastClosure(targetType);
    const shiftStartIso = lastClosure ? lastClosure.date : null;
    const shiftStartFormatted = lastClosure 
        ? new Date(lastClosure.date).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })
        : 'Inicio del Sistema';

    // Base initial cash balance for active shift of this specific caja
    const initialBalance = roundCashAmount(lastClosure ? (lastClosure.actualCash || 0) : 0);

    // Filter sales in current shift for this specific caja
    const shiftSales = state.sales ? state.sales.filter(s => {
        if (shiftStartIso && new Date(s.date) <= new Date(shiftStartIso)) return false;
        const saleSource = s.stockSource || 'local';
        return saleSource === targetType;
    }) : [];

    const completedSales = shiftSales.filter(s => s.status === 'completed');

    const resolvePayments = (s) => typeof getSalePayments === 'function'
        ? getSalePayments(s)
        : [{ method: s.paymentMethod === 'mp' ? 'mercadopago' : (s.paymentMethod || 'cash'), amount: Number(s.total) || 0 }];

    let cashSales = 0;
    let cashSalesCount = 0;
    let transferSales = 0;
    let transferSalesCount = 0;
    let mpSales = 0;
    let mpSalesCount = 0;
    let cardSales = 0;
    let cardSalesCount = 0;
    let creditSales = 0;
    let creditSalesCount = 0;

    completedSales.forEach(s => {
        const parts = resolvePayments(s);
        let hasCash = false, hasTransfer = false, hasMp = false, hasCard = false, hasCredit = false;
        parts.forEach(p => {
            if (p.method === 'cash') {
                cashSales += p.amount;
                hasCash = true;
            } else if (p.method === 'transfer') {
                transferSales += p.amount;
                hasTransfer = true;
            } else if (p.method === 'mercadopago' || p.method === 'mp') {
                mpSales += p.amount;
                hasMp = true;
            } else if (p.method === 'card') {
                cardSales += p.amount;
                hasCard = true;
            } else if (p.method === 'credit') {
                creditSales += p.amount;
                hasCredit = true;
            }
        });
        if (hasCash) cashSalesCount++;
        if (hasTransfer) transferSalesCount++;
        if (hasMp) mpSalesCount++;
        if (hasCard) cardSalesCount++;
        if (hasCredit) creditSalesCount++;
    });

    const voidsTotal = roundCashAmount(shiftSales
        .filter(s => s.status === 'voided')
        .reduce((sum, s) => {
            const cashPart = resolvePayments(s)
                .filter(p => p.method === 'cash')
                .reduce((pSum, p) => pSum + p.amount, 0);
            return sum + cashPart;
        }, 0));

    cashSales = roundCashAmount(cashSales);
    transferSales = roundCashAmount(transferSales);
    mpSales = roundCashAmount(mpSales);
    cardSales = roundCashAmount(cardSales);
    creditSales = roundCashAmount(creditSales);

    // Totales Digitales y Generales
    const digitalTotal = roundCashAmount(transferSales + mpSales + cardSales);
    const otherSales = roundCashAmount(completedSales.reduce((sum, s) => {
        const nonCash = resolvePayments(s)
            .filter(p => p.method !== 'cash')
            .reduce((pSum, p) => pSum + p.amount, 0);
        return sum + nonCash;
    }, 0));
    const grandTotal = roundCashAmount(cashSales + otherSales);

    // Filter cash movements in current shift for this specific caja
    const shiftMovements = state.cashMovements ? state.cashMovements.filter(m => {
        if (shiftStartIso && new Date(m.date) <= new Date(shiftStartIso)) return false;
        const movementCaja = m.cajaType || 'local';
        return movementCaja === targetType;
    }) : [];

    const isCashMovement = (m) => !m.paymentMethod || m.paymentMethod === 'cash';

    const cashInflows = shiftMovements.filter(m => m.type === 'inflow' && isCashMovement(m));
    const inflowsTotal = roundCashAmount(cashInflows.reduce((sum, m) => sum + (Number(m.amount) || 0), 0));
    const inflowsCount = cashInflows.length;

    const cashOutflows = shiftMovements.filter(m => m.type === 'outflow' && isCashMovement(m));
    const outflowsTotal = roundCashAmount(cashOutflows.reduce((sum, m) => sum + (Number(m.amount) || 0), 0));
    const outflowsCount = cashOutflows.length;

    // cashSales ya excluye ventas anuladas (status !== 'completed'), por lo que voidsTotal no debe restarse de nuevo
    const expectedCash = roundCashAmount(initialBalance + cashSales + inflowsTotal - outflowsTotal);

    return {
        currency,
        cajaType: targetType,
        cajaTitle: targetType === 'wholesale' ? 'Caja Mayorista' : 'Caja Local (Mostrador)',
        lastClosure,
        shiftStartIso,
        shiftStartFormatted,
        initialBalance,
        cashSales,
        cashSalesCount,
        transferSales,
        transferSalesCount,
        mpSales,
        mpSalesCount,
        cardSales,
        cardSalesCount,
        creditSales,
        creditSalesCount,
        digitalTotal,
        otherSales,
        grandTotal,
        inflowsTotal,
        inflowsCount,
        outflowsTotal,
        outflowsCount,
        voidsTotal,
        expectedCash,
        shiftMovements,
        shiftSales
    };
}

function renderCaja() {
    const metrics = getShiftMetrics(currentCashScope);
    const currency = metrics.currency;

    // Update shift status badge text
    const shiftStatusEl = document.getElementById('caja-shift-status-text');
    if (shiftStatusEl) {
        if (currentCashScope === 'local') {
            shiftStatusEl.textContent = `Turno Local: En curso (desde ${metrics.shiftStartFormatted})`;
        } else if (currentCashScope === 'wholesale') {
            shiftStatusEl.textContent = `Turno Mayorista: En curso (desde ${metrics.shiftStartFormatted})`;
        } else {
            shiftStatusEl.textContent = `Vista Consolidada (Local + Mayorista)`;
        }
    }

    // Update metric card labels according to active scope
    const balanceValEl = document.getElementById('caja-metric-balance');
    if (balanceValEl) {
        balanceValEl.textContent = `${currency}${metrics.expectedCash.toFixed(2)}`;
        const balanceLabel = balanceValEl.previousElementSibling;
        const balanceSubtext = balanceValEl.nextElementSibling;
        if (balanceLabel) {
            if (currentCashScope === 'local') balanceLabel.textContent = "Saldo en Caja (Efectivo Local)";
            else if (currentCashScope === 'wholesale') balanceLabel.textContent = "Saldo en Caja (Efectivo Mayorista)";
            else balanceLabel.textContent = "Saldo en Caja (Consolidado Ambas)";
        }
        if (balanceSubtext) {
            if (currentCashScope === 'local') balanceSubtext.textContent = "Dinero físico disponible en Local";
            else if (currentCashScope === 'wholesale') balanceSubtext.textContent = "Dinero físico disponible en Mayorista";
            else balanceSubtext.textContent = "Total físico disponible en ambas cajas";
        }
    }

    document.getElementById('caja-metric-sales').textContent = `${currency}${metrics.cashSales.toFixed(2)}`;
    document.getElementById('caja-metric-sales-count').textContent = `${metrics.cashSalesCount} transacciones`;

    const elTransfer = document.getElementById('caja-metric-transfer');
    if (elTransfer) elTransfer.textContent = `${currency}${metrics.transferSales.toFixed(2)}`;
    const elTransferCount = document.getElementById('caja-metric-transfer-count');
    if (elTransferCount) elTransferCount.textContent = `${metrics.transferSalesCount} transacciones`;

    const elMp = document.getElementById('caja-metric-mp');
    if (elMp) elMp.textContent = `${currency}${metrics.mpSales.toFixed(2)}`;
    const elMpCount = document.getElementById('caja-metric-mp-count');
    if (elMpCount) elMpCount.textContent = `${metrics.mpSalesCount} transacciones`;

    document.getElementById('caja-metric-inflows').textContent = `${currency}${metrics.inflowsTotal.toFixed(2)}`;
    document.getElementById('caja-metric-inflows-count').textContent = `${metrics.inflowsCount} movimientos`;
    document.getElementById('caja-metric-outflows').textContent = `${currency}${metrics.outflowsTotal.toFixed(2)}`;
    document.getElementById('caja-metric-outflows-count').textContent = `${metrics.outflowsCount} movimientos`;

    const balanceCard = document.getElementById('caja-metric-balance').closest('.metric-card');
    if (metrics.expectedCash < 0) {
        balanceCard.style.borderColor = 'var(--danger)';
    } else {
        balanceCard.style.borderColor = '';
    }

    if (activeCajaTab === 'closures') {
        renderCierresHistorial();
        return;
    }

    // Render Turno Actual movements
    const searchVal = document.getElementById('caja-search').value.toLowerCase();
    const typeVal = document.getElementById('caja-filter-type').value;
    const tbody = document.getElementById('caja-table-body');

    const allMovements = compileAllCashMovements(metrics.shiftStartIso, currentCashScope);

    const filtered = allMovements.filter(m => {
        const matchesSearch = m.concept.toLowerCase().includes(searchVal) || m.notes.toLowerCase().includes(searchVal);
        const matchesType = !typeVal || m.type === typeVal;
        return matchesSearch && matchesType;
    });

    const totalItems = filtered.length;
    const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
    if (cajaPage > totalPages) cajaPage = totalPages;

    const startIdx = (cajaPage - 1) * itemsPerPage;
    const endIdx = startIdx + itemsPerPage;
    const pageItems = filtered.slice(startIdx, endIdx);

    if (pageItems.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" class="text-center text-muted" style="padding: 40px;">
                    No se registran movimientos en el turno actual con los filtros seleccionados.
                </td>
            </tr>
        `;
        document.getElementById('caja-pagination').innerHTML = '';
        return;
    }

    let rowsHtml = '';
    pageItems.forEach(m => {
        let typeBadgeClass = 'badge-primary';
        let customBadgeStyle = '';
        let typeText = 'Venta';
        let amountPrefix = '+';
        let amountClass = 'text-success';

        if (m.type === 'inflow') {
            typeBadgeClass = 'badge-success';
            typeText = 'Ingreso Manual';
            amountPrefix = '+';
            amountClass = 'text-success';
        } else if (m.type === 'outflow') {
            typeBadgeClass = 'badge-danger';
            typeText = 'Egreso Manual';
            amountPrefix = '-';
            amountClass = 'text-danger';
        } else if (m.type === 'voided') {
            typeBadgeClass = 'badge-warning';
            typeText = 'Anulación';
            amountPrefix = '-';
            amountClass = 'text-danger';
        } else if (m.type === 'sale') {
            typeBadgeClass = 'badge-primary';
            typeText = 'Venta Efectivo';
            amountPrefix = '+';
            amountClass = 'text-success';
        } else if (m.type === 'sale_transfer') {
            typeBadgeClass = '';
            customBadgeStyle = 'background: rgba(2, 132, 199, 0.15); color: #0284c7; font-weight: 700;';
            typeText = 'Transferencia';
            amountPrefix = '+';
            amountClass = 'text-success';
        } else if (m.type === 'sale_mp') {
            typeBadgeClass = '';
            customBadgeStyle = 'background: rgba(0, 158, 227, 0.15); color: #009ee3; font-weight: 700;';
            typeText = 'Mercado Pago';
            amountPrefix = '+';
            amountClass = 'text-success';
        } else if (m.type === 'sale_card') {
            typeBadgeClass = '';
            customBadgeStyle = 'background: rgba(139, 92, 246, 0.15); color: #8b5cf6; font-weight: 700;';
            typeText = 'Tarjeta';
            amountPrefix = '+';
            amountClass = 'text-success';
        } else if (m.type === 'sale_credit') {
            typeBadgeClass = '';
            customBadgeStyle = 'background: rgba(245, 158, 11, 0.15); color: #d97706; font-weight: 700;';
            typeText = 'Cta. Cte.';
            amountPrefix = '+';
            amountClass = 'text-muted';
        }

        const isWholesale = m.cajaType === 'wholesale';
        const cajaBadge = isWholesale
            ? `<span class="badge" style="background: rgba(139, 92, 246, 0.15); color: #8b5cf6; font-weight: 700;"><i data-lucide="warehouse" style="width:12px;height:12px;vertical-align:middle;margin-right:2px;"></i> Mayorista</span>`
            : `<span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #10b981; font-weight: 700;"><i data-lucide="store" style="width:12px;height:12px;vertical-align:middle;margin-right:2px;"></i> Local</span>`;

        rowsHtml += `
            <tr>
                <td>${new Date(m.date).toLocaleString('es-ES')}</td>
                <td>${cajaBadge}</td>
                <td><span class="badge ${typeBadgeClass}" ${customBadgeStyle ? `style="${customBadgeStyle}"` : ''}>${typeText}</span></td>
                <td style="font-weight: 500;">${m.concept}</td>
                <td class="text-right ${amountClass}" style="font-weight: 700;">
                    ${amountPrefix}${currency}${m.amount.toFixed(2)}
                </td>
                <td class="text-muted" style="font-size: 13px;">${m.notes || '-'}</td>
            </tr>
        `;
    });
    tbody.innerHTML = rowsHtml;

    document.getElementById('caja-pagination').innerHTML = `
        <span>Mostrando registros ${startIdx + 1}-${Math.min(endIdx, totalItems)} de ${totalItems}</span>
        <div class="flex-align-center" style="gap: 8px;">
            <button class="btn btn-secondary btn-icon-only" onclick="changeCajaPage(-1)" ${cajaPage === 1 ? 'disabled' : ''}><i data-lucide="chevron-left" style="width:14px; height:14px;"></i></button>
            <span>Pág. ${cajaPage} de ${totalPages}</span>
            <button class="btn btn-secondary btn-icon-only" onclick="changeCajaPage(1)" ${cajaPage === totalPages ? 'disabled' : ''}><i data-lucide="chevron-right" style="width:14px; height:14px;"></i></button>
        </div>
    `;

    if (window.lucide) lucide.createIcons();
}

window.changeCajaPage = function (delta) {
    cajaPage += delta;
    renderCaja();
};

window.switchCajaViewTab = function(tabName) {
    activeCajaTab = tabName;
    const btnMovements = document.getElementById('caja-tab-movements-btn');
    const btnClosures = document.getElementById('caja-tab-closures-btn');
    const cardMovements = document.getElementById('caja-movements-card');
    const cardClosures = document.getElementById('caja-closures-card');

    if (tabName === 'closures') {
        if (btnMovements) btnMovements.classList.remove('active-tab');
        if (btnClosures) btnClosures.classList.add('active-tab');
        if (cardMovements) cardMovements.style.display = 'none';
        if (cardClosures) cardClosures.style.display = 'block';
        renderCierresHistorial();
    } else {
        if (btnClosures) btnClosures.classList.remove('active-tab');
        if (btnMovements) btnMovements.classList.add('active-tab');
        if (cardClosures) cardClosures.style.display = 'none';
        if (cardMovements) cardMovements.style.display = 'block';
        cajaPage = 1;
        renderCaja();
    }
};

function renderCierresHistorial() {
    const currency = state.settings.currency || '$';
    const tbody = document.getElementById('closures-table-body');
    if (!tbody) return;

    const filterSelect = document.getElementById('closures-filter-caja');
    const filterVal = filterSelect ? filterSelect.value : 'all';

    let closures = state.cashClosures ? [...state.cashClosures].sort((a, b) => new Date(b.date) - new Date(a.date)) : [];

    if (filterVal === 'local') {
        closures = closures.filter(c => (c.cajaType || 'local') === 'local');
    } else if (filterVal === 'wholesale') {
        closures = closures.filter(c => c.cajaType === 'wholesale');
    }

    const totalItems = closures.length;
    const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
    if (closuresPage > totalPages) closuresPage = totalPages;

    const startIdx = (closuresPage - 1) * itemsPerPage;
    const endIdx = startIdx + itemsPerPage;
    const pageItems = closures.slice(startIdx, endIdx);

    if (pageItems.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="10" class="text-center text-muted" style="padding: 40px;">
                    No se registran cierres de caja con los filtros seleccionados.
                </td>
            </tr>
        `;
        document.getElementById('closures-pagination').innerHTML = '';
        return;
    }

    let rowsHtml = '';
    pageItems.forEach(c => {
        const diff = c.difference || 0;
        let diffBadgeClass = 'badge-success';
        let diffText = `${currency}0.00`;

        if (diff > 0) {
            diffBadgeClass = 'badge-primary';
            diffText = `+${currency}${diff.toFixed(2)} (Sobrante)`;
        } else if (diff < 0) {
            diffBadgeClass = 'badge-danger';
            diffText = `-${currency}${Math.abs(diff).toFixed(2)} (Faltante)`;
        } else {
            diffBadgeClass = 'badge-success';
            diffText = `${currency}0.00 (Cuadrada)`;
        }

        const isWholesale = c.cajaType === 'wholesale';
        const cajaBadge = isWholesale
            ? `<span class="badge" style="background: rgba(139, 92, 246, 0.15); color: #8b5cf6; font-weight: 700;"><i data-lucide="warehouse" style="width:12px;height:12px;vertical-align:middle;margin-right:2px;"></i> Mayorista</span>`
            : `<span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #10b981; font-weight: 700;"><i data-lucide="store" style="width:12px;height:12px;vertical-align:middle;margin-right:2px;"></i> Local</span>`;

        rowsHtml += `
            <tr>
                <td style="font-weight: 700; color: var(--primary);">#${c.closureNumber || 1}</td>
                <td>${new Date(c.date).toLocaleString('es-ES')}</td>
                <td>${cajaBadge}</td>
                <td>${c.cashierName || c.closedBy}</td>
                <td class="text-right" style="font-weight: 700;">${currency}${(c.actualCash || 0).toFixed(2)}</td>
                <td class="text-right" style="color: #0284c7; font-weight: 600;">+${currency}${(c.transferSales || 0).toFixed(2)}</td>
                <td class="text-right" style="color: #009ee3; font-weight: 600;">+${currency}${(c.mpSales || 0).toFixed(2)}</td>
                <td class="text-right"><span class="badge ${diffBadgeClass}">${diffText}</span></td>
                <td class="text-center">
                    <span class="badge ${c.emailSentTo ? 'badge-success' : 'badge-warning'}">
                        ${c.emailSentTo ? 'Enviado' : 'Pendiente'}
                    </span>
                </td>
                <td class="text-center">
                    <button class="btn btn-secondary btn-sm" onclick="viewClosureDetail('${c.id}')" title="Ver comprobante y reenviar">
                        <i data-lucide="eye" style="width:14px; height:14px;"></i> Detalle
                    </button>
                </td>
            </tr>
        `;
    });
    tbody.innerHTML = rowsHtml;

    document.getElementById('closures-pagination').innerHTML = `
        <span>Mostrando cierres ${startIdx + 1}-${Math.min(endIdx, totalItems)} de ${totalItems}</span>
        <div class="flex-align-center" style="gap: 8px;">
            <button class="btn btn-secondary btn-icon-only" onclick="changeClosuresPage(-1)" ${closuresPage === 1 ? 'disabled' : ''}><i data-lucide="chevron-left" style="width:14px; height:14px;"></i></button>
            <span>Pág. ${closuresPage} de ${totalPages}</span>
            <button class="btn btn-secondary btn-icon-only" onclick="changeClosuresPage(1)" ${closuresPage === totalPages ? 'disabled' : ''}><i data-lucide="chevron-right" style="width:14px; height:14px;"></i></button>
        </div>
    `;

    if (window.lucide) lucide.createIcons();
}

window.changeClosuresPage = function(delta) {
    closuresPage += delta;
    renderCierresHistorial();
};

function populateCierreModal(cajaType) {
    const selectedCaja = cajaType === 'wholesale' ? 'wholesale' : 'local';
    const metrics = getShiftMetrics(selectedCaja);
    const currency = metrics.currency;
    const cajaName = selectedCaja === 'wholesale' ? 'Mayorista' : 'Local (Mostrador)';

    const setElText = (id, text) => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
    };

    setElText('cierre-initial-balance-display', `${currency}${metrics.initialBalance.toFixed(2)}`);
    setElText('cierre-cash-sales-display', `+${currency}${metrics.cashSales.toFixed(2)} (${metrics.cashSalesCount} ventas)`);
    setElText('cierre-inflows-display', `+${currency}${metrics.inflowsTotal.toFixed(2)} (${metrics.inflowsCount} mov.)`);
    setElText('cierre-outflows-display', `-${currency}${metrics.outflowsTotal.toFixed(2)} (${metrics.outflowsCount} mov.)`);
    setElText('cierre-voids-display', `${currency}${metrics.voidsTotal.toFixed(2)}`);
    setElText('cierre-expected-display', `${currency}${metrics.expectedCash.toFixed(2)}`);

    setElText('cierre-transfer-sales-display', `+${currency}${metrics.transferSales.toFixed(2)} (${metrics.transferSalesCount} ventas)`);
    setElText('cierre-mp-sales-display', `+${currency}${metrics.mpSales.toFixed(2)} (${metrics.mpSalesCount} ventas)`);
    setElText('cierre-card-sales-display', `+${currency}${metrics.cardSales.toFixed(2)} (${metrics.cardSalesCount} ventas)`);
    setElText('cierre-credit-sales-display', `+${currency}${metrics.creditSales.toFixed(2)} (${metrics.creditSalesCount} ventas)`);
    setElText('cierre-digital-total-display', `${currency}${metrics.digitalTotal.toFixed(2)}`);
    setElText('cierre-grand-total-display', `${currency}${metrics.grandTotal.toFixed(2)}`);
    setElText('cierre-other-sales-display', `${currency}${metrics.otherSales.toFixed(2)}`);
    setElText('cierre-shift-period-text', `Turno ${cajaName} desde: ${metrics.shiftStartFormatted}`);

    const actualInput = document.getElementById('cierre-actual-cash');
    if (actualInput) {
        // Evitar valor negativo por defecto cuando expectedCash < 0 (chocaría con min="0")
        actualInput.value = Math.max(0, metrics.expectedCash).toFixed(2);
    }

    updateCierreDifferenceBadge();
}

function openCierreCajaModal() {
    const typeSelect = document.getElementById('cierre-caja-type');
    const defaultType = currentCashScope === 'wholesale' ? 'wholesale' : 'local';
    if (typeSelect) {
        typeSelect.value = defaultType;
    }

    populateCierreModal(defaultType);

    const notesInput = document.getElementById('cierre-notes');
    if (notesInput) {
        notesInput.value = '';
    }

    openModal('modal-cierre-caja');
}

function updateCierreDifferenceBadge() {
    const typeSelect = document.getElementById('cierre-caja-type');
    const selectedCaja = typeSelect ? (typeSelect.value || 'local') : 'local';
    const metrics = getShiftMetrics(selectedCaja);
    const currency = metrics.currency;
    const actualVal = parseFloat(document.getElementById('cierre-actual-cash').value) || 0;
    const diff = actualVal - metrics.expectedCash;
    const badgeEl = document.getElementById('cierre-diff-badge');
    if (!badgeEl) return;

    if (Math.abs(diff) < 0.009) {
        badgeEl.style.background = 'rgba(16,185,129,0.15)';
        badgeEl.style.color = '#10b981';
        badgeEl.textContent = `Caja Cuadrada (${currency}0.00)`;
    } else if (diff > 0) {
        badgeEl.style.background = 'rgba(59,130,246,0.15)';
        badgeEl.style.color = '#3b82f6';
        badgeEl.textContent = `Sobrante de Caja (+${currency}${diff.toFixed(2)})`;
    } else {
        badgeEl.style.background = 'rgba(239,68,68,0.15)';
        badgeEl.style.color = '#ef4444';
        badgeEl.textContent = `FALTANTE DE CAJA (-${currency}${Math.abs(diff).toFixed(2)})`;
    }
}

let isProcessingCierre = false;

async function processCierreCaja(e) {
    e.preventDefault();
    if (isProcessingCierre) return;

    const cierreModal = document.getElementById('modal-cierre-caja');
    if (cierreModal && !cierreModal.classList.contains('active')) return;

    const actualInput = document.getElementById('cierre-actual-cash');
    const rawActual = actualInput ? actualInput.value.trim() : '';
    const parsedActual = parseFloat(rawActual);
    if (rawActual === '' || isNaN(parsedActual) || parsedActual < 0) {
        alert('Ingresa un monto válido de efectivo contado en caja (mayor o igual a 0).');
        if (actualInput) actualInput.focus();
        return;
    }

    const typeSelect = document.getElementById('cierre-caja-type');
    const cajaType = typeSelect ? (typeSelect.value || 'local') : 'local';
    const cajaName = cajaType === 'wholesale' ? 'Mayorista' : 'Local (Mostrador)';

    const lastClosure = getLastClosure(cajaType);
    if (lastClosure && lastClosure.date) {
        const msSinceLast = Date.now() - new Date(lastClosure.date).getTime();
        if (msSinceLast >= 0 && msSinceLast < 60000) {
            alert(`Ya se registró un cierre para Caja ${cajaName} (#${lastClosure.closureNumber || 1}) hace unos segundos.`);
            closeModal('modal-cierre-caja');
            return;
        }
    }

    const metrics = getShiftMetrics(cajaType);
    if (lastClosure && metrics.shiftSales.length === 0 && metrics.shiftMovements.length === 0) {
        const confirmEmpty = confirm(`No hay ventas ni movimientos nuevos desde el último cierre (#${lastClosure.closureNumber || 1}) de Caja ${cajaName}.\n¿Seguro que deseas registrar otro cierre de caja?`);
        if (!confirmEmpty) return;
    }

    isProcessingCierre = true;
    const submitBtn = document.getElementById('cierre-submit-btn');
    const originalBtnHtml = submitBtn ? submitBtn.innerHTML : '';
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = 'Cerrando caja...';
    }

    try {
        const actualCash = roundCashAmount(parsedActual);
        const difference = roundCashAmount(actualCash - metrics.expectedCash);
        const emailEl = document.getElementById('cierre-target-email');
        const targetEmail = (emailEl ? emailEl.value.trim() : '') || 'dhmotopartes@gmail.com';
        const notesEl = document.getElementById('cierre-notes');
        const notes = notesEl ? notesEl.value.trim() : '';

        const cashierEmail = 'dhmotopartes@gmail.com';
        let cashierName = 'Cajero DH Motopartes';
        if (typeof currentUserProfile !== 'undefined' && currentUserProfile && (currentUserProfile.first_name || currentUserProfile.last_name)) {
            cashierName = `${currentUserProfile.first_name || ''} ${currentUserProfile.last_name || ''}`.trim();
        }

        if (!state.cashClosures) state.cashClosures = [];
        const closuresOfThisCaja = state.cashClosures.filter(c => (c.cajaType || 'local') === cajaType);
        const closureNumber = closuresOfThisCaja.length + 1;
        const globalClosureNumber = state.cashClosures.length + 1;

        const closureObj = {
            id: `CLO-${Date.now()}`,
            cajaType: cajaType,
            cajaName: cajaName,
            closureNumber: closureNumber,
            globalClosureNumber: globalClosureNumber,
            date: new Date().toISOString(),
            openedAt: metrics.shiftStartIso || new Date().toISOString(),
            closedBy: cashierEmail,
            cashierName: cashierName,
            initialBalance: metrics.initialBalance,
            cashSales: metrics.cashSales,
            cashSalesCount: metrics.cashSalesCount,
            transferSales: metrics.transferSales,
            transferSalesCount: metrics.transferSalesCount,
            mpSales: metrics.mpSales,
            mpSalesCount: metrics.mpSalesCount,
            cardSales: metrics.cardSales,
            cardSalesCount: metrics.cardSalesCount,
            creditSales: metrics.creditSales,
            creditSalesCount: metrics.creditSalesCount,
            digitalTotal: metrics.digitalTotal,
            otherSales: metrics.otherSales,
            grandTotal: metrics.grandTotal,
            inflows: metrics.inflowsTotal,
            inflowsCount: metrics.inflowsCount,
            outflows: metrics.outflowsTotal,
            outflowsCount: metrics.outflowsCount,
            voidsTotal: metrics.voidsTotal,
            expectedCash: metrics.expectedCash,
            actualCash: actualCash,
            difference: difference,
            notes: notes,
            emailSentTo: targetEmail,
            emailStatus: 'pending'
        };

        state.cashClosures.push(closureObj);
        saveDatabase();

        // Guardar respaldo automático al cerrar caja
        if (typeof runDailyAutoBackup === 'function') {
            runDailyAutoBackup('cierre', true).catch(err => console.warn('Backup post-cierre:', err));
        }

        // Cerrar modal y refrescar vista inmediatamente para no quedar bloqueado por la red
        closeModal('modal-cierre-caja');
        if (typeof playScanSound === 'function') playScanSound('success');
        cajaPage = 1;
        renderCaja();

        // Enviar correo de cierre
        const emailOk = await sendCierreEmail(closureObj);
        closureObj.emailStatus = emailOk ? 'sent' : 'failed';
        saveDatabase();
        renderCierresHistorial();

        const emailNote = emailOk
            ? `El reporte fue enviado a ${targetEmail}.`
            : `El cierre quedó guardado correctamente, pero no se pudo enviar el correo a ${targetEmail} (puedes reenviarlo desde Historial de Cierres).`;
        alert(`¡Cierre de Caja ${cajaName} #${closureNumber} realizado con éxito!\n${emailNote}`);
    } finally {
        isProcessingCierre = false;
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = originalBtnHtml;
        }
    }
}

async function sendCierreEmail(closureObj) {
    const targetEmail = closureObj.emailSentTo || closureObj.targetEmail || 'dhmotopartes@gmail.com';
    const storeName = (state.settings && state.settings.storeName) || 'DH Motopartes';
    const currency = (state.settings && state.settings.currency) || '$';
    const cajaName = closureObj.cajaName || (closureObj.cajaType === 'wholesale' ? 'Mayorista' : 'Local (Mostrador)');

    try {
        if (typeof supabaseClient !== 'undefined' && supabaseClient) {
            const { error } = await supabaseClient.functions.invoke('send-cierre-email', {
                body: {
                    closureId: closureObj.id,
                    cajaType: closureObj.cajaType || 'local',
                    cajaName: cajaName,
                    closureNumber: closureObj.closureNumber,
                    date: closureObj.date,
                    openedAt: closureObj.openedAt,
                    closedBy: closureObj.closedBy,
                    cashierName: closureObj.cashierName,
                    storeName: `${storeName} - ${cajaName}`,
                    initialBalance: closureObj.initialBalance,
                    cashSales: closureObj.cashSales,
                    cashSalesCount: closureObj.cashSalesCount,
                    transferSales: closureObj.transferSales || 0,
                    transferSalesCount: closureObj.transferSalesCount || 0,
                    mpSales: closureObj.mpSales || 0,
                    mpSalesCount: closureObj.mpSalesCount || 0,
                    cardSales: closureObj.cardSales || 0,
                    cardSalesCount: closureObj.cardSalesCount || 0,
                    digitalTotal: closureObj.digitalTotal || 0,
                    otherSales: closureObj.otherSales,
                    grandTotal: closureObj.grandTotal || ((closureObj.cashSales || 0) + (closureObj.otherSales || 0)),
                    inflows: closureObj.inflows,
                    inflowsCount: closureObj.inflowsCount,
                    outflows: closureObj.outflows,
                    outflowsCount: closureObj.outflowsCount,
                    voidsTotal: closureObj.voidsTotal,
                    expectedCash: closureObj.expectedCash,
                    actualCash: closureObj.actualCash,
                    difference: closureObj.difference,
                    notes: closureObj.notes,
                    targetEmail: targetEmail,
                    currency: currency
                }
            });
            if (error) {
                console.warn("Respuesta de Edge Function send-cierre-email:", error);
                return false;
            }
            return true;
        }
        return false;
    } catch (err) {
        console.warn("No se pudo invocar directamente la Edge Function de correo:", err);
        return false;
    }
}

window.viewClosureDetail = function(closureId) {
    const closure = state.cashClosures ? state.cashClosures.find(c => c.id === closureId) : null;
    if (!closure) return;

    const currency = state.settings.currency || '$';
    const storeName = state.settings.storeName || 'DH Motopartes';
    const formattedDate = new Date(closure.date).toLocaleString('es-ES', { dateStyle: 'full', timeStyle: 'medium' });
    const isWholesale = closure.cajaType === 'wholesale';
    const cajaLabel = isWholesale ? 'MAYORISTA' : 'LOCAL (MOSTRADOR)';
    const cajaBadgeStyle = isWholesale 
        ? 'background: rgba(139, 92, 246, 0.15); color: #8b5cf6; border: 1px solid rgba(139, 92, 246, 0.3);' 
        : 'background: rgba(16, 185, 129, 0.15); color: #10b981; border: 1px solid rgba(16, 185, 129, 0.3);';

    const diff = closure.difference || 0;
    let diffColor = '#10b981';
    let diffText = 'CAJA CUADRADA ($0.00)';
    if (diff > 0) {
        diffColor = '#3b82f6';
        diffText = `SOBRANTE (+${currency}${diff.toFixed(2)})`;
    } else if (diff < 0) {
        diffColor = '#ef4444';
        diffText = `FALTANTE (-${currency}${Math.abs(diff).toFixed(2)})`;
    }

    const detailHtml = `
        <div class="closure-ticket-view" style="font-family: monospace; font-size: 13px; color: var(--text-main); line-height: 1.5; padding: 10px;">
            <div style="text-align: center; border-bottom: 1px dashed var(--border-color); padding-bottom: 10px; margin-bottom: 10px;">
                <h3 style="margin: 0; font-size: 18px; font-weight: 800;">${storeName}</h3>
                <div style="margin: 6px 0;">
                    <span style="display: inline-block; padding: 4px 12px; border-radius: 20px; font-size: 12px; font-weight: 800; text-transform: uppercase; ${cajaBadgeStyle}">
                        ${isWholesale ? '🏢' : '🏪'} CAJA ${cajaLabel}
                    </span>
                </div>
                <p style="margin: 2px 0 0 0; font-size: 12px; color: var(--text-muted);">COMPROBANTE DE CIERRE DE CAJA #${closure.closureNumber || 1}</p>
                <div style="margin-top: 6px; font-weight: 700; color: ${diffColor}; font-size: 13px;">${diffText}</div>
            </div>

            <div style="margin-bottom: 10px; font-size: 12px;">
                <div><strong>Folio:</strong> ${closure.id}</div>
                <div><strong>Caja:</strong> ${closure.cajaName || (isWholesale ? 'Mayorista' : 'Local')}</div>
                <div><strong>Fecha Cierre:</strong> ${formattedDate}</div>
                <div><strong>Cajero:</strong> ${closure.cashierName || closure.closedBy}</div>
                <div><strong>Enviado a:</strong> ${closure.emailSentTo || closure.targetEmail || 'dhmotopartes@gmail.com'}</div>
            </div>

            <table style="width: 100%; border-collapse: collapse; margin-bottom: 10px; font-size: 12px;">
                <tbody>
                    <tr><td>Fondo de Apertura:</td><td style="text-align: right;">${currency}${(closure.initialBalance || 0).toFixed(2)}</td></tr>
                    <tr style="color: var(--emerald);"><td>(+) Ventas Efectivo:</td><td style="text-align: right;">+${currency}${(closure.cashSales || 0).toFixed(2)}</td></tr>
                    <tr style="color: var(--emerald);"><td>(+) Otros Ingresos:</td><td style="text-align: right;">+${currency}${(closure.inflows || 0).toFixed(2)}</td></tr>
                    <tr style="color: var(--danger);"><td>(-) Egresos / Retiros:</td><td style="text-align: right;">-${currency}${(closure.outflows || 0).toFixed(2)}</td></tr>
                    <tr style="color: var(--text-muted);"><td>Anulaciones Efectivo (info):</td><td style="text-align: right;">${currency}${(closure.voidsTotal || 0).toFixed(2)}</td></tr>
                    <tr style="border-top: 1px dashed var(--border-color); font-weight: 700; font-size: 13px;">
                        <td>EFECTIVO ESPERADO:</td>
                        <td style="text-align: right;">${currency}${(closure.expectedCash || 0).toFixed(2)}</td>
                    </tr>
                    <tr style="font-weight: 700; font-size: 13px;">
                        <td>EFECTIVO REAL:</td>
                        <td style="text-align: right;">${currency}${(closure.actualCash || 0).toFixed(2)}</td>
                    </tr>
                    <tr style="font-weight: 700; color: ${diffColor};">
                        <td>DIFERENCIA:</td>
                        <td style="text-align: right;">${diff >= 0 ? '+' : ''}${currency}${diff.toFixed(2)}</td>
                    </tr>
                </tbody>
            </table>

            <div style="border-top: 1px dashed var(--border-color); padding-top: 8px; margin-top: 6px; font-size: 12px;">
                <div style="font-weight: 700; margin-bottom: 6px; text-transform: uppercase; color: var(--text-muted); font-size: 11px;">
                    COBROS DIGITALES REGISTRADOS:
                </div>
                <div style="display: flex; justify-content: space-between; color: #0284c7; margin-bottom: 3px;">
                    <span>Transferencias Bancarias:</span>
                    <strong>${currency}${(closure.transferSales || 0).toFixed(2)} (${closure.transferSalesCount || 0} v.)</strong>
                </div>
                <div style="display: flex; justify-content: space-between; color: #009ee3; margin-bottom: 3px;">
                    <span>Mercado Pago:</span>
                    <strong>${currency}${(closure.mpSales || 0).toFixed(2)} (${closure.mpSalesCount || 0} v.)</strong>
                </div>
                ${(closure.cardSales || 0) > 0 ? `
                <div style="display: flex; justify-content: space-between; color: #8b5cf6; margin-bottom: 3px;">
                    <span>Tarjetas Débito/Crédito:</span>
                    <strong>${currency}${(closure.cardSales || 0).toFixed(2)} (${closure.cardSalesCount || 0} v.)</strong>
                </div>
                ` : ''}
                <div style="display: flex; justify-content: space-between; font-weight: 700; border-top: 1px dotted var(--border-color); margin-top: 5px; padding-top: 5px;">
                    <span>TOTAL COBROS DIGITALES:</span>
                    <strong>${currency}${((closure.digitalTotal !== undefined ? closure.digitalTotal : (closure.transferSales || 0) + (closure.mpSales || 0) + (closure.cardSales || 0)) || closure.otherSales || 0).toFixed(2)}</strong>
                </div>
                <div style="display: flex; justify-content: space-between; font-weight: 800; font-size: 13px; margin-top: 6px; padding-top: 4px; border-top: 1px solid var(--border-color); color: var(--primary);">
                    <span>TOTAL FACTURADO DEL TURNO:</span>
                    <strong>${currency}${((closure.grandTotal !== undefined ? closure.grandTotal : ((closure.cashSales || 0) + (closure.otherSales || 0)))).toFixed(2)}</strong>
                </div>
            </div>

            ${closure.notes ? `
            <div style="border-top: 1px dashed var(--border-color); padding-top: 6px; margin-top: 6px; font-size: 12px; font-style: italic;">
                <strong>Observaciones:</strong> ${closure.notes}
            </div>
            ` : ''}
        </div>
    `;

    document.getElementById('cierre-detail-content').innerHTML = detailHtml;
    const printBtn = document.getElementById('cierre-print-btn');
    if (printBtn) printBtn.onclick = () => window.print();
    const resendBtn = document.getElementById('cierre-resend-email-btn');
    if (resendBtn) {
        resendBtn.onclick = async () => {
            await sendCierreEmail(closure);
            alert(`Reporte de Cierre ${closure.cajaName || ''} #${closure.closureNumber} reenviado a ${closure.targetEmail || 'dhmotopartes@gmail.com'}`);
        };
    }

    openModal('modal-cierre-detail');
};

function saveCajaMovement(e) {
    e.preventDefault();

    const type = document.getElementById('caja-movement-type-field').value;
    const destSelect = document.getElementById('caja-movement-destination');
    const cajaType = destSelect ? destSelect.value : (currentCashScope === 'wholesale' ? 'wholesale' : 'local');
    const amount = parseFloat(document.getElementById('caja-movement-amount').value) || 0;
    const concept = document.getElementById('caja-movement-concept').value.trim();
    const notes = document.getElementById('caja-movement-notes').value.trim();

    if (amount <= 0) {
        alert("El monto debe ser mayor a 0.");
        return;
    }

    const movement = {
        id: `cm_${Date.now()}`,
        date: new Date().toISOString(),
        type,
        cajaType,
        amount,
        concept,
        notes
    };

    if (!state.cashMovements) state.cashMovements = [];
    state.cashMovements.push(movement);
    saveDatabase();

    closeModal('modal-caja-movement');
    document.getElementById('caja-movement-form').reset();

    renderCaja();
    playScanSound('success');
}

function compileAllCashMovements(shiftStartIso, cajaScope = currentCashScope) {
    let movements = [];
    const lastLocalClosure = getLastClosure('local');
    const lastWholesaleClosure = getLastClosure('wholesale');

    // Add manual cash movements
    if (state.cashMovements) {
        state.cashMovements.forEach(m => {
            const mCaja = m.cajaType || 'local';
            if (cajaScope !== 'all' && mCaja !== cajaScope) return;

            // Check shift boundary
            if (cajaScope === 'all') {
                const shiftBoundary = mCaja === 'wholesale' 
                    ? (lastWholesaleClosure ? lastWholesaleClosure.date : null) 
                    : (lastLocalClosure ? lastLocalClosure.date : null);
                if (shiftBoundary && new Date(m.date) <= new Date(shiftBoundary)) return;
            } else {
                if (shiftStartIso && new Date(m.date) <= new Date(shiftStartIso)) return;
            }

            movements.push({
                id: m.id,
                date: m.date,
                cajaType: mCaja,
                type: m.type, // 'inflow' | 'outflow'
                amount: m.amount,
                concept: m.concept,
                notes: m.notes || ''
            });
        });
    }

    // Add all sales during this shift (Cash, Transfer, Mercado Pago, Card, Credit)
    if (state.sales) {
        state.sales.forEach(s => {
            const sCaja = s.stockSource || 'local';
            if (cajaScope !== 'all' && sCaja !== cajaScope) return;

            // Check shift boundary
            if (cajaScope === 'all') {
                const shiftBoundary = sCaja === 'wholesale' 
                    ? (lastWholesaleClosure ? lastWholesaleClosure.date : null) 
                    : (lastLocalClosure ? lastLocalClosure.date : null);
                if (shiftBoundary && new Date(s.date) <= new Date(shiftBoundary)) return;
            } else {
                if (shiftStartIso && new Date(s.date) <= new Date(shiftStartIso)) return;
            }

            if (s.status === 'completed') {
                const currency = (state.settings && state.settings.currency) || '$';
                const parts = typeof getSalePayments === 'function'
                    ? getSalePayments(s)
                    : [{ method: s.paymentMethod === 'mp' ? 'mercadopago' : (s.paymentMethod || 'cash'), amount: Number(s.total) || 0 }];
                const isMixed = parts.length > 1 || s.paymentMethod === 'mixed';
                const mixSuffix = isMixed ? ` - Pago Mixto` : '';
                const notesStr = isMixed
                    ? `Cliente: ${s.customerName || 'Consumidor Final'} (Total venta: ${currency}${(Number(s.total) || 0).toFixed(2)})`
                    : `Cliente: ${s.customerName || 'Consumidor Final'}`;

                parts.forEach(p => {
                    let mType = 'sale';
                    let mConcept = `Venta en Efectivo (Folio: ${s.id}${mixSuffix})`;
                    if (p.method === 'transfer') {
                        mType = 'sale_transfer';
                        mConcept = `Venta Transferencia Bancaria (Folio: ${s.id}${mixSuffix})`;
                    } else if (p.method === 'mercadopago' || p.method === 'mp') {
                        mType = 'sale_mp';
                        const opMp = s.mercadoPago ? ` · QR Op. ${s.mercadoPago.payment_id || s.mercadoPago.order_id}` : '';
                        mConcept = `Venta Mercado Pago (Folio: ${s.id}${mixSuffix}${opMp})`;
                    } else if (p.method === 'card') {
                        mType = 'sale_card';
                        mConcept = `Venta con Tarjeta (Folio: ${s.id}${mixSuffix})`;
                    } else if (p.method === 'credit') {
                        mType = 'sale_credit';
                        mConcept = `Venta Cuenta Corriente (Folio: ${s.id}${mixSuffix})`;
                    }
                    movements.push({
                        id: s.id,
                        date: s.date,
                        cajaType: sCaja,
                        type: mType,
                        amount: p.amount,
                        concept: mConcept,
                        notes: notesStr
                    });
                });
            } else if (s.status === 'voided') {
                const methodLabel = typeof getSalePaymentLabel === 'function'
                    ? getSalePaymentLabel(s, true)
                    : (typeof getPaymentMethodLabel === 'function' ? getPaymentMethodLabel(s.paymentMethod) : (s.paymentMethod || 'Venta'));
                movements.push({
                    id: s.id,
                    date: s.date,
                    cajaType: sCaja,
                    type: 'voided',
                    amount: s.total,
                    concept: `Anulación Venta (${methodLabel} - Folio: ${s.id})`,
                    notes: `Reembolso de venta por anulación`
                });
            }
        });
    }

    return movements.sort((a, b) => new Date(b.date) - new Date(a.date)); // descending date (newest first)
}

