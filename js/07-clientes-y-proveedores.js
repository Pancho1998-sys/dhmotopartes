/* ==========================================================================
   4. CUSTOMERS VIEW CONTROLLER
   ========================================================================== */
/* ==========================================================================
   4. CUSTOMERS VIEW CONTROLLER
   ========================================================================== */
function renderCustomers() {
    updateCustomersMetrics();
    renderCustomersTable();
}

function updateCustomersMetrics() {
    const customersList = state.customers || [];
    const totalCustomers = customersList.length;
    const totalDebt = customersList.reduce((sum, c) => sum + ((c.deuda || 0) > 0 ? c.deuda : 0), 0);
    const totalCredit = customersList.reduce((sum, c) => sum + ((c.deuda || 0) < 0 ? Math.abs(c.deuda) : 0), 0);
    const indebtedCount = customersList.filter(c => (c.deuda || 0) > 0).length;
    const creditCount = customersList.filter(c => (c.deuda || 0) < 0).length;

    const totalEl = document.getElementById('customers-metric-total');
    const debtEl = document.getElementById('customers-metric-total-debt');
    const countEl = document.getElementById('customers-metric-indebted-count');

    if (totalEl) totalEl.textContent = totalCustomers;
    if (debtEl) debtEl.textContent = `${state.settings.currency}${totalDebt.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    if (countEl) {
        let subtext = `${indebtedCount} ${indebtedCount === 1 ? 'cliente con deuda' : 'clientes con deuda'}`;
        if (creditCount > 0) {
            subtext += ` | ${creditCount} a favor (${state.settings.currency}${totalCredit.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`;
        }
        countEl.textContent = subtext;
    }
}

function renderCustomersTable() {
    const searchVal = document.getElementById('customers-search').value.toLowerCase();
    const tbody = document.getElementById('customers-table-body');

    const filtered = state.customers.filter(c => {
        return c.name.toLowerCase().includes(searchVal) ||
            (c.phone && c.phone.includes(searchVal)) ||
            (c.email && c.email.toLowerCase().includes(searchVal)) ||
            (c.dni && c.dni.includes(searchVal));
    });

    const totalItems = filtered.length;
    const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
    if (customersPage > totalPages) customersPage = totalPages;

    const startIdx = (customersPage - 1) * itemsPerPage;
    const endIdx = startIdx + itemsPerPage;
    const pageItems = filtered.slice(startIdx, endIdx);

    if (pageItems.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="8" class="text-center text-muted" style="padding: 40px;">
                    No hay clientes registrados en el sistema.
                </td>
            </tr>
        `;
        document.getElementById('customers-pagination').innerHTML = '';
        return;
    }

    let rowsHtml = '';
    pageItems.forEach(c => {
        const RF = window.ReglasFiscales;
        const docTipoNum = Number(c.doc_tipo) || 96;
        let docLabel = docTipoNum === 99 ? "CF" : (RF ? RF.docTipoNombre(docTipoNum) : "DNI");
        let ivaLabel = RF ? RF.condIvaNombre(Number(c.cond_iva_receptor) || 5) : "Consumidor Final";

        const debt = c.deuda || 0;
        let debtBadge = '';
        if (debt > 0) {
            debtBadge = `<span class="badge badge-danger" style="font-weight: 700;">Debe ${state.settings.currency}${debt.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>`;
        } else if (debt < 0) {
            debtBadge = `<span class="badge badge-success" style="font-weight: 700;">A favor: ${state.settings.currency}${Math.abs(debt).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>`;
        } else {
            debtBadge = `<span class="badge badge-secondary" style="opacity: 0.85;">Al día (${state.settings.currency}0.00)</span>`;
        }

        rowsHtml += `
            <tr>
                <td>${c.id}</td>
                <td style="font-weight: 600;">
                    ${c.name}
                    <div style="font-size: 11px; color: var(--text-muted); font-weight: normal; margin-top: 2px;">
                        ${docLabel}: ${c.dni || 'No registrado'} | ${ivaLabel}
                    </div>
                </td>
                <td>${c.phone || '<span class="text-muted">No registrado</span>'}</td>
                <td>${c.email || '<span class="text-muted">No registrado</span>'}</td>
                <td class="text-center" style="font-weight: 700; color: var(--primary);">${c.points} pts</td>
                <td class="text-right">${debtBadge}</td>
                <td>${c.dateRegistered || '-'}</td>
                <td class="text-center">
                    <div class="table-action-btn-group">
                        <button class="btn ${debt > 0 ? 'btn-emerald' : 'btn-secondary'} btn-icon-only" onclick="openCustomerPaymentModal('${c.id}')" title="${debt < 0 ? 'Registrar Abono A Favor' : 'Cobrar / Abonar Cta. Cte.'}"><i data-lucide="hand-coins" style="width:14px; height:14px;"></i></button>
                        <button class="btn btn-secondary btn-icon-only" onclick="openCustomerMovementsModal('${c.id}')" title="Ver Historial Cta. Cte."><i data-lucide="history" style="width:14px; height:14px;"></i></button>
                        <button class="btn btn-secondary btn-icon-only" onclick="editCustomer('${c.id}')" title="Editar"><i data-lucide="edit-3" style="width:14px; height:14px;"></i></button>
                        <button class="btn btn-danger btn-outline btn-icon-only" onclick="deleteCustomer('${c.id}')" title="Eliminar"><i data-lucide="trash-2" style="width:14px; height:14px;"></i></button>
                    </div>
                </td>
            </tr>
        `;
    });
    tbody.innerHTML = rowsHtml;

    document.getElementById('customers-pagination').innerHTML = `
        <span>Mostrando registros ${startIdx + 1}-${Math.min(endIdx, totalItems)} de ${totalItems}</span>
        <div class="flex-align-center" style="gap: 8px;">
            <button class="btn btn-secondary btn-icon-only" onclick="changeCustomersPage(-1)" ${customersPage === 1 ? 'disabled' : ''}><i data-lucide="chevron-left" style="width:14px; height:14px;"></i></button>
            <span>Pág. ${customersPage} de ${totalPages}</span>
            <button class="btn btn-secondary btn-icon-only" onclick="changeCustomersPage(1)" ${customersPage === totalPages ? 'disabled' : ''}><i data-lucide="chevron-right" style="width:14px; height:14px;"></i></button>
        </div>
    `;

    if (window.lucide) lucide.createIcons();
}

window.changeCustomersPage = function (delta) {
    customersPage += delta;
    renderCustomersTable();
};

// Llena los desplegables fiscales del cliente con los códigos de ARCA (js/19-reglas-fiscales.js)
function poblarSelectsFiscalesCliente() {
    const RF = window.ReglasFiscales;
    if (!RF) return;
    const docSel = document.getElementById('cust-doc-tipo');
    const ivaSel = document.getElementById('cust-iva-condition');
    if (docSel) {
        docSel.innerHTML = RF.DOC_TIPOS.map(d => `<option value="${d.id}">${d.nombre}</option>`).join('');
        docSel.value = '96';
    }
    if (ivaSel) {
        ivaSel.innerHTML = RF.COND_IVA.map(c => `<option value="${c.id}">${c.nombre}</option>`).join('');
        ivaSel.value = '5';
    }
}

// Datos fiscales coherentes para poder facturarle (devuelve el error o null)
function validarDatosFiscalesCliente(docTipo, docNro, condIva) {
    const RF = window.ReglasFiscales;
    if (!RF) return null;
    const digits = String(docNro || '').replace(/D/g, '');
    const hasDoc = docTipo !== 99 && digits !== '' && digits !== '0';
    const condNombre = RF.condIvaNombre(condIva);
    if ([1, 6, 13, 16].includes(condIva) && (docTipo !== 80 || !hasDoc)) {
        return `Un cliente "${condNombre}" necesita su CUIT (se le hace Factura A). Elegí tipo de documento CUIT y cargalo.`;
    }
    if (condIva !== 5 && !hasDoc) {
        return `Un cliente "${condNombre}" debe tener documento (CUIT) para poder facturarle.`;
    }
    if (hasDoc) {
        const v = RF.validarDocumento(docTipo, digits);
        if (!v.ok) return v.error;
    }
    return null;
}

function saveCustomer(e) {
    e.preventDefault();

    const id = document.getElementById('customer-id-field').value;
    const firstName = document.getElementById('cust-first-name').value.trim();
    const lastName = document.getElementById('cust-last-name').value.trim();
    const dni = document.getElementById('cust-dni').value.trim();
    const phone = document.getElementById('cust-phone').value.trim();
    const email = document.getElementById('cust-email').value.trim();
    const points = parseInt(document.getElementById('cust-points').value) || 0;
    const docTipo = parseInt(document.getElementById('cust-doc-tipo').value) || 96;
    const condIva = parseInt(document.getElementById('cust-iva-condition').value) || 5;
    const defaultPriceList = document.getElementById('cust-price-list').value;
    const hasCreditAccount = document.getElementById('cust-has-credit') ? document.getElementById('cust-has-credit').checked : true;
    const creditLimit = parseFloat(document.getElementById('cust-credit-limit') ? document.getElementById('cust-credit-limit').value : 0) || 0;
    const debtInput = document.getElementById('cust-initial-debt');
    const enteredDebt = debtInput ? (parseFloat(debtInput.value) || 0) : 0;

    const fiscalError = validarDatosFiscalesCliente(docTipo, dni, condIva);
    if (fiscalError) {
        alert(fiscalError);
        return;
    }

    const compiledName = `${firstName} ${lastName}`;

    if (!id) {
        // Create new
        const newCustomerMovements = [];
        if (enteredDebt !== 0) {
            newCustomerMovements.push({
                id: `cc_${Date.now()}`,
                date: new Date().toISOString(),
                type: enteredDebt > 0 ? 'initial_balance' : 'payment',
                amount: Math.abs(enteredDebt),
                description: 'Saldo inicial cargado manualmente'
            });
        }

        state.customers.push({
            id: `c_${Date.now()}`,
            firstName,
            lastName,
            name: compiledName,
            dni,
            phone,
            email,
            points,
            doc_tipo: docTipo,
            cond_iva_receptor: condIva,
            defaultPriceList,
            hasCreditAccount,
            creditLimit,
            deuda: enteredDebt,
            ctaCteMovements: newCustomerMovements,
            dateRegistered: new Date().toISOString().split('T')[0]
        });
    } else {
        // Edit existing
        const customer = state.customers.find(c => c.id === id);
        if (customer) {
            customer.firstName = firstName;
            customer.lastName = lastName;
            customer.name = compiledName;
            customer.dni = dni;
            customer.phone = phone;
            customer.email = email;
            customer.points = points;
            customer.doc_tipo = docTipo;
            customer.cond_iva_receptor = condIva;
            customer.defaultPriceList = defaultPriceList;
            customer.hasCreditAccount = hasCreditAccount;
            customer.creditLimit = creditLimit;

            // Handle manual debt adjustment during edit
            const currentDebt = customer.deuda || 0;
            if (Math.abs(enteredDebt - currentDebt) > 0.001) {
                const diff = Math.round((enteredDebt - currentDebt) * 100) / 100;
                customer.deuda = enteredDebt;
                if (!customer.ctaCteMovements) customer.ctaCteMovements = [];
                customer.ctaCteMovements.push({
                    id: `cc_${Date.now()}`,
                    date: new Date().toISOString(),
                    type: diff > 0 ? 'initial_balance' : 'payment',
                    amount: Math.abs(diff),
                    description: `Ajuste manual de saldo (${diff > 0 ? 'Incremento' : 'Disminución'})`
                });
            }
        }
    }

    saveDatabase();
    closeModal('modal-customer');

    // Refresh current view (POS or CRM)
    if (window.location.hash === '#pos') {
        renderPOS();
    } else {
        renderCustomers();
    }

    playScanSound('success');
}

window.editCustomer = function (id) {
    const c = state.customers.find(cust => cust.id === id);
    if (!c) return;

    document.getElementById('customer-modal-title').textContent = "Editar Cliente";
    document.getElementById('customer-id-field').value = c.id;
    document.getElementById('cust-first-name').value = c.firstName || c.name.split(' ')[0] || '';
    document.getElementById('cust-last-name').value = c.lastName || c.name.split(' ').slice(1).join(' ') || '';
    document.getElementById('cust-dni').value = c.dni || '';
    document.getElementById('cust-phone').value = c.phone || '';
    document.getElementById('cust-email').value = c.email || '';
    document.getElementById('cust-points').value = c.points;
    const hasCreditCheckbox = document.getElementById('cust-has-credit');
    if (hasCreditCheckbox) hasCreditCheckbox.checked = c.hasCreditAccount !== false;
    const creditLimitInput = document.getElementById('cust-credit-limit');
    if (creditLimitInput) creditLimitInput.value = c.creditLimit || '';
    const debtInput = document.getElementById('cust-initial-debt');
    if (debtInput) debtInput.value = (c.deuda || 0).toFixed(2);

    const docTipoSelect = document.getElementById('cust-doc-tipo');
    const dniInput = document.getElementById('cust-dni');
    const ivaSelect = document.getElementById('cust-iva-condition');

    if (docTipoSelect) docTipoSelect.value = c.doc_tipo || '96';
    if (ivaSelect) ivaSelect.value = c.cond_iva_receptor || '5';
    const priceListSelect = document.getElementById('cust-price-list');
    if (priceListSelect) {
        let defaultList = c.defaultPriceList || 'price';
        if (defaultList === 'priceDiscount') defaultList = 'priceWholesale';
        priceListSelect.value = defaultList;
    }

    if (docTipoSelect && dniInput) {
        if (docTipoSelect.value === '99') {
            dniInput.readOnly = true;
            dniInput.required = false;
        } else {
            dniInput.readOnly = false;
            dniInput.required = false;
        }
    }

    openModal('modal-customer');
};

/* ==========================================================================
   CUSTOMER ACCOUNT MOVEMENTS & PAYMENTS LOGIC
   ========================================================================== */
window.openCustomerPaymentModal = function (customerId) {
    const c = state.customers.find(cust => cust.id === customerId);
    if (!c) return;

    document.getElementById('cust-pay-id').value = c.id;
    document.getElementById('cust-pay-name').textContent = c.name;
    const debt = c.deuda || 0;
    const debtEl = document.getElementById('cust-pay-current-debt');
    if (debt > 0) {
        debtEl.textContent = `${state.settings.currency}${debt.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (Deuda)`;
        debtEl.style.color = 'var(--danger)';
    } else if (debt < 0) {
        debtEl.textContent = `${state.settings.currency}${Math.abs(debt).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (A Favor)`;
        debtEl.style.color = 'var(--success)';
    } else {
        debtEl.textContent = `${state.settings.currency}0.00 (Sin Deuda)`;
        debtEl.style.color = 'var(--text-muted)';
    }
    document.getElementById('cust-pay-amount').value = debt > 0 ? debt.toFixed(2) : '';
    document.getElementById('cust-pay-amount').removeAttribute('max');
    document.getElementById('cust-pay-notes').value = '';

    const destSelect = document.getElementById('cust-pay-destination');
    if (destSelect) {
        destSelect.value = (c.customerType === 'wholesale' || c.priceList === 'priceWholesale') ? 'wholesale' : 'local';
    }

    openModal('modal-customer-payment');
};

window.setFullDebtPayment = function () {
    const custId = document.getElementById('cust-pay-id').value;
    const c = state.customers.find(cust => cust.id === custId);
    if (c && c.deuda > 0) {
        document.getElementById('cust-pay-amount').value = c.deuda.toFixed(2);
    }
};

window.saveCustomerPayment = function (e) {
    e.preventDefault();

    const custId = document.getElementById('cust-pay-id').value;
    const c = state.customers.find(cust => cust.id === custId);
    if (!c) {
        alert("Cliente no encontrado.");
        return;
    }

    const amount = parseFloat(document.getElementById('cust-pay-amount').value) || 0;
    const method = document.getElementById('cust-pay-method').value;
    const notes = document.getElementById('cust-pay-notes').value.trim();
    const destSelect = document.getElementById('cust-pay-destination');
    const cajaDestination = destSelect ? destSelect.value : ((c.customerType === 'wholesale' || c.priceList === 'priceWholesale') ? 'wholesale' : 'local');

    if (amount <= 0) {
        alert("Ingrese un monto válido a abonar.");
        return;
    }

    // Deduct debt (allows negative numbers representing Saldo a Favor)
    c.deuda = Math.round(((c.deuda || 0) - amount) * 100) / 100;

    // Register movement in customer's credit history
    if (!c.ctaCteMovements) c.ctaCteMovements = [];
    c.ctaCteMovements.push({
        id: `cc_${Date.now()}`,
        date: new Date().toISOString(),
        type: 'payment',
        amount: amount,
        paymentMethod: method,
        description: notes || `Abono a Cuenta Corriente (${getPaymentMethodLabel(method)})`
    });

    // Register cash inflow movement in main Cash module
    if (!state.cashMovements) state.cashMovements = [];
    state.cashMovements.push({
        id: `cm_${Date.now()}`,
        date: new Date().toISOString(),
        type: 'inflow',
        cajaType: cajaDestination,
        amount: amount,
        paymentMethod: method,
        concept: `Cobro Cta. Cte. - ${c.name}`,
        notes: notes || `Cobro de deuda de cliente vía ${getPaymentMethodLabel(method)} (${cajaDestination === 'wholesale' ? 'Mayorista' : 'Local'})`
    });

    saveDatabase();
    closeModal('modal-customer-payment');
    renderCustomers();
    if (window.location.hash === '#caja' && typeof renderCaja === 'function') {
        renderCaja();
    }

    playScanSound('success');
    let debtStatusMsg = '';
    if (c.deuda > 0) {
        debtStatusMsg = `Saldo deudor restante: ${state.settings.currency}${c.deuda.toFixed(2)}`;
    } else if (c.deuda < 0) {
        debtStatusMsg = `Saldo a favor generado: ${state.settings.currency}${Math.abs(c.deuda).toFixed(2)}`;
    } else {
        debtStatusMsg = `Cuenta al día (${state.settings.currency}0.00)`;
    }
    alert(`✅ ¡Abono de ${state.settings.currency}${amount.toFixed(2)} registrado con éxito para ${c.name}!\n${debtStatusMsg}.`);
};

let currentMovementsCustomerId = null;

window.openCustomerMovementsModal = function (customerId) {
    const c = state.customers.find(cust => cust.id === customerId);
    if (!c) return;

    currentMovementsCustomerId = customerId;

    document.getElementById('cust-mov-name').textContent = c.name;
    document.getElementById('cust-mov-info').textContent = `DNI/CUIT: ${c.dni || 'Sin registro'} | Teléfono: ${c.phone || 'Sin registro'}`;
    const debt = c.deuda || 0;
    const debtEl = document.getElementById('cust-mov-debt-display');
    if (debt > 0) {
        debtEl.textContent = `${state.settings.currency}${debt.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (Deuda)`;
        debtEl.style.color = 'var(--danger)';
    } else if (debt < 0) {
        debtEl.textContent = `${state.settings.currency}${Math.abs(debt).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (A Favor)`;
        debtEl.style.color = 'var(--success)';
    } else {
        debtEl.textContent = `${state.settings.currency}0.00 (Al día)`;
        debtEl.style.color = 'var(--text-muted)';
    }

    const tbody = document.getElementById('cust-movements-tbody');
    const movements = [...(c.ctaCteMovements || [])].sort((a, b) => new Date(b.date) - new Date(a.date));

    if (movements.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="4" class="text-center text-muted" style="padding: 30px;">
                    No hay registros de movimientos en la Cuenta Corriente de este cliente.
                </td>
            </tr>
        `;
    } else {
        let rowsHtml = '';
        movements.forEach(m => {
            const dateFormatted = new Date(m.date).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
            const isCharge = m.type === 'charge' || m.type === 'initial_balance';
            let badge = '';
            if (m.type === 'charge') {
                badge = `<span class="badge badge-danger">Cargo (Compra)</span>`;
            } else if (m.type === 'initial_balance') {
                badge = `<span class="badge" style="background: rgba(245, 158, 11, 0.15); color: #d97706; font-weight: 700; border: 1px solid rgba(245, 158, 11, 0.3);">Saldo Inicial</span>`;
            } else if (m.type === 'void') {
                badge = `<span class="badge badge-success">Anulación Venta</span>`;
            } else {
                badge = `<span class="badge badge-success">Abono (Pago)</span>`;
            }
            const amountFormatted = isCharge 
                ? `+${state.settings.currency}${m.amount.toFixed(2)}` 
                : `-${state.settings.currency}${m.amount.toFixed(2)}`;
            const amountColor = isCharge ? 'color: var(--danger); font-weight: 700;' : 'color: var(--success); font-weight: 700;';

            rowsHtml += `
                <tr>
                    <td>${dateFormatted}</td>
                    <td>${badge}</td>
                    <td>${m.description || m.concept || '-'}</td>
                    <td class="text-right" style="${amountColor}">${amountFormatted}</td>
                </tr>
            `;
        });
        tbody.innerHTML = rowsHtml;
    }

    openModal('modal-customer-movements');
};

window.printCustomerStatement = function () {
    if (!currentMovementsCustomerId) return;
    const c = state.customers.find(cust => cust.id === currentMovementsCustomerId);
    if (!c) return;

    const movements = [...(c.ctaCteMovements || [])].sort((a, b) => new Date(a.date) - new Date(b.date));
    let printContent = `
        <div style="font-family: Arial, sans-serif; padding: 20px; max-width: 700px; margin: auto;">
            <div style="text-align: center; border-bottom: 2px solid #333; padding-bottom: 10px; margin-bottom: 20px;">
                <h2 style="margin: 0; text-transform: uppercase;">${state.settings.storeName || 'DH Motopartes'}</h2>
                <h4 style="margin: 5px 0 0 0; color: #555;">ESTADO DE CUENTA CORRIENTE DE CLIENTE</h4>
            </div>
            <div style="margin-bottom: 20px;">
                <p style="margin: 4px 0;"><strong>Cliente:</strong> ${c.name}</p>
                <p style="margin: 4px 0;"><strong>DNI / CUIT:</strong> ${c.dni || 'Sin documento'}</p>
                <p style="margin: 4px 0;"><strong>Teléfono:</strong> ${c.phone || '-'}</p>
                <p style="margin: 4px 0; font-size: 16px;"><strong>Saldo Actual:</strong> ${(c.deuda || 0) > 0 ? `<span style="color: red;">$${(c.deuda || 0).toFixed(2)} (Saldo Deudor)</span>` : ((c.deuda || 0) < 0 ? `<span style="color: green;">$${Math.abs(c.deuda || 0).toFixed(2)} (Saldo a Favor)</span>` : `<span style="color: #666;">$0.00 (Al día)</span>`)}</p>
            </div>
            <table style="width: 100%; border-collapse: collapse; margin-top: 15px; font-size: 13px;">
                <thead>
                    <tr style="background: #f2f2f2; border-bottom: 2px solid #ccc;">
                        <th style="padding: 8px; text-align: left;">Fecha</th>
                        <th style="padding: 8px; text-align: left;">Tipo</th>
                        <th style="padding: 8px; text-align: left;">Descripción</th>
                        <th style="padding: 8px; text-align: right;">Monto</th>
                    </tr>
                </thead>
                <tbody>
    `;

    movements.forEach(m => {
        const dateFormatted = new Date(m.date).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
        const isCharge = m.type === 'charge' || m.type === 'initial_balance';
        const typeStr = m.type === 'charge' ? 'Cargo' : (m.type === 'initial_balance' ? 'Saldo Inicial' : 'Abono');
        const sign = isCharge ? '+' : '-';
        printContent += `
            <tr style="border-bottom: 1px solid #eee;">
                <td style="padding: 8px;">${dateFormatted}</td>
                <td style="padding: 8px;">${typeStr}</td>
                <td style="padding: 8px;">${m.description || '-'}</td>
                <td style="padding: 8px; text-align: right; font-weight: bold; color: ${isCharge ? '#d32f2f' : '#388e3c'};">${sign}$${m.amount.toFixed(2)}</td>
            </tr>
        `;
    });

    printContent += `
                </tbody>
            </table>
            <div style="margin-top: 40px; text-align: center; font-size: 11px; color: #777;">
                Documento emitido el ${new Date().toLocaleString('es-AR')} - ${state.settings.storeName}
            </div>
        </div>
    `;

    const printWin = window.open('', '_blank');
    printWin.document.write(`<html><head><title>Estado de Cuenta - ${c.name}</title></head><body>${printContent}</body></html>`);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => {
        printWin.print();
        printWin.close();
    }, 250);
};

window.deleteCustomer = function (id) {
    if (confirm("¿Deseas eliminar a este cliente de la base de datos? Sus puntos acumulados y registro de cuenta corriente se perderán.")) {
        state.customers = state.customers.filter(c => c.id !== id);
        saveDatabaseAfterUserDelete();
        renderCustomers();
        playScanSound('fail');
    }
};

/* ==========================================================================
   4.5. SUPPLIERS VIEW CONTROLLER
   ========================================================================== */
function renderSuppliers() {
    renderSuppliersTable();
    updateSuppliersMetrics();
}

function updateSuppliersMetrics() {
    const suppliersList = state.suppliers || [];
    const totalCount = suppliersList.length;
    
    let totalDebt = 0;
    let indebtedCount = 0;
    
    suppliersList.forEach(s => {
        const debtVal = parseFloat(s.debt) || 0;
        if (debtVal > 0) {
            totalDebt += debtVal;
            indebtedCount++;
        }
    });

    const countEl = document.getElementById('suppliers-metric-count');
    const debtEl = document.getElementById('suppliers-metric-total-debt');
    const indebtedEl = document.getElementById('suppliers-metric-indebted-count');

    if (countEl) countEl.textContent = totalCount;
    if (debtEl) {
        const currency = (state.settings && state.settings.currency) || "$";
        debtEl.textContent = `${currency}${totalDebt.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }
    if (indebtedEl) indebtedEl.textContent = `${indebtedCount} proveedores con deuda`;
}

function renderSuppliersTable() {
    const searchInput = document.getElementById('suppliers-search');
    const searchVal = searchInput ? searchInput.value.toLowerCase() : '';
    const tbody = document.getElementById('suppliers-table-body');
    if (!tbody) return;

    const filtered = (state.suppliers || []).filter(s => {
        return (s.name || '').toLowerCase().includes(searchVal) ||
            (s.contactName || '').toLowerCase().includes(searchVal) ||
            (s.phone && s.phone.includes(searchVal)) ||
            (s.email && s.email.toLowerCase().includes(searchVal));
    });

    const totalItems = filtered.length;
    const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
    if (suppliersPage > totalPages) suppliersPage = totalPages;

    const startIdx = (suppliersPage - 1) * itemsPerPage;
    const endIdx = startIdx + itemsPerPage;
    const pageItems = filtered.slice(startIdx, endIdx);

    if (pageItems.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="7" class="text-center text-muted" style="padding: 40px;">
                    No se registran proveedores en el sistema.
                </td>
            </tr>
        `;
        const pagEl = document.getElementById('suppliers-pagination');
        if (pagEl) pagEl.innerHTML = '';
        return;
    }

    const currency = (state.settings && state.settings.currency) || "$";
    let rowsHtml = '';
    pageItems.forEach(s => {
        const debtVal = parseFloat(s.debt) || 0;
        const formattedDebt = `${currency}${debtVal.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        const debtClass = debtVal > 0 ? 'text-danger font-bold' : 'text-muted';

        rowsHtml += `
            <tr>
                <td>${s.id}</td>
                <td style="font-weight: 600;">
                    ${s.name}
                    ${s.notes ? `<div style="font-size: 11px; color: var(--text-muted); font-weight: normal; margin-top: 2px;">Nota: ${s.notes}</div>` : ''}
                </td>
                <td>${s.contactName || '<span class="text-muted">—</span>'}</td>
                <td>${s.phone || '<span class="text-muted">—</span>'}</td>
                <td>${s.email || '<span class="text-muted">—</span>'}</td>
                <td class="text-right ${debtClass}" style="font-weight: 700;">${formattedDebt}</td>
                <td class="text-center">
                    <div class="table-action-btn-group">
                        <button class="btn btn-emerald btn-outline btn-icon-only" onclick="openSupplierPayment('${s.id}')" title="Registrar Pago"><i data-lucide="hand-coins" style="width:14px; height:14px;"></i></button>
                        <button class="btn btn-secondary btn-icon-only" onclick="editSupplier('${s.id}')" title="Editar"><i data-lucide="edit-3" style="width:14px; height:14px;"></i></button>
                        <button class="btn btn-danger btn-outline btn-icon-only" onclick="deleteSupplier('${s.id}')" title="Eliminar"><i data-lucide="trash-2" style="width:14px; height:14px;"></i></button>
                    </div>
                </td>
            </tr>
        `;
    });
    tbody.innerHTML = rowsHtml;

    const pagEl = document.getElementById('suppliers-pagination');
    if (pagEl) {
        pagEl.innerHTML = `
            <span>Mostrando registros ${startIdx + 1}-${Math.min(endIdx, totalItems)} de ${totalItems}</span>
            <div class="flex-align-center" style="gap: 8px;">
                <button class="btn btn-secondary btn-icon-only" onclick="changeSuppliersPage(-1)" ${suppliersPage === 1 ? 'disabled' : ''}><i data-lucide="chevron-left" style="width:14px; height:14px;"></i></button>
                <span>Pág. ${suppliersPage} de ${totalPages}</span>
                <button class="btn btn-secondary btn-icon-only" onclick="changeSuppliersPage(1)" ${suppliersPage === totalPages ? 'disabled' : ''}><i data-lucide="chevron-right" style="width:14px; height:14px;"></i></button>
            </div>
        `;
    }

    if (window.lucide) lucide.createIcons();
}

window.changeSuppliersPage = function (delta) {
    suppliersPage += delta;
    renderSuppliersTable();
};

function saveSupplier(e) {
    e.preventDefault();

    const id = document.getElementById('supplier-id-field').value;
    const name = document.getElementById('supp-name').value.trim();
    const contactName = document.getElementById('supp-contact').value.trim();
    const phone = document.getElementById('supp-phone').value.trim();
    const email = document.getElementById('supp-email').value.trim();
    const address = document.getElementById('supp-address').value.trim();
    const debt = parseFloat(document.getElementById('supp-debt').value) || 0;
    const notes = document.getElementById('supp-notes').value.trim();

    if (!state.suppliers) state.suppliers = [];

    if (!id) {
        // Create new
        state.suppliers.push({
            id: `s_${Date.now()}`,
            name,
            contactName,
            phone,
            email,
            address,
            debt,
            notes,
            dateRegistered: new Date().toISOString().split('T')[0]
        });
    } else {
        // Edit existing
        const supplier = state.suppliers.find(s => s.id === id);
        if (supplier) {
            supplier.name = name;
            supplier.contactName = contactName;
            supplier.phone = phone;
            supplier.email = email;
            supplier.address = address;
            supplier.debt = debt;
            supplier.notes = notes;
        }
    }

    saveDatabase();
    closeModal('modal-supplier');
    renderSuppliers();
    playScanSound('success');
}

window.editSupplier = function (id) {
    const s = state.suppliers.find(supp => supp.id === id);
    if (!s) return;

    document.getElementById('supplier-modal-title').textContent = "Editar Proveedor";
    document.getElementById('supplier-id-field').value = s.id;
    document.getElementById('supp-name').value = s.name;
    document.getElementById('supp-contact').value = s.contactName || '';
    document.getElementById('supp-phone').value = s.phone || '';
    document.getElementById('supp-email').value = s.email || '';
    document.getElementById('supp-address').value = s.address || '';
    document.getElementById('supp-debt').value = s.debt || 0;
    document.getElementById('supp-notes').value = s.notes || '';

    openModal('modal-supplier');
};

window.deleteSupplier = function (id) {
    if (confirm("¿Deseas eliminar a este proveedor de la base de datos?")) {
        state.suppliers = state.suppliers.filter(s => s.id !== id);
        saveDatabase();
        renderSuppliers();
        playScanSound('fail');
    }
};

window.openSupplierPayment = function (id) {
    const s = state.suppliers.find(supp => supp.id === id);
    if (!s) return;

    document.getElementById('supp-pay-id-field').value = s.id;
    document.getElementById('supp-pay-name').textContent = s.name;

    const currency = (state.settings && state.settings.currency) || "$";
    const debtVal = parseFloat(s.debt) || 0;
    document.getElementById('supp-pay-current-debt').textContent = `${currency}${debtVal.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    document.getElementById('supp-pay-amount').value = "";
    document.getElementById('supp-pay-amount').max = debtVal;
    document.getElementById('supp-pay-outflow-check').checked = true;

    openModal('modal-supplier-payment');
};

window.processSupplierPayment = function (e) {
    e.preventDefault();

    const id = document.getElementById('supp-pay-id-field').value;
    const amount = parseFloat(document.getElementById('supp-pay-amount').value) || 0;
    const logOutflow = document.getElementById('supp-pay-outflow-check').checked;

    if (amount <= 0) return;

    const supplier = state.suppliers.find(s => s.id === id);
    if (!supplier) return;

    const previousDebt = parseFloat(supplier.debt) || 0;
    supplier.debt = Math.max(0, previousDebt - amount);

    // Register as cash outflow if selected
    if (logOutflow) {
        if (!state.cashMovements) state.cashMovements = [];
        state.cashMovements.push({
            id: `cm_${Date.now()}`,
            date: new Date().toISOString(),
            type: "outflow",
            amount: amount,
            concept: `Pago a Proveedor: ${supplier.name}`,
            notes: `Abono de deuda. Saldo anterior: $${previousDebt.toFixed(2)}. Saldo restante: $${supplier.debt.toFixed(2)}.`
        });
    }

    saveDatabase();
    closeModal('modal-supplier-payment');
    renderSuppliers();
    playScanSound('success');
};

