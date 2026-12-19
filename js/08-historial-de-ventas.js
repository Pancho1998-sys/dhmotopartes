/* ==========================================================================
   5. SALES HISTORY VIEW CONTROLLER
   ========================================================================== */
let activeReceiptId = '';

async function renderHistory() {
    const tbody = document.getElementById('history-table-body');
    
    // Show Negocio column header if saas_admin or superadmin
    const negocioHeader = document.getElementById('history-header-negocio');
    if (negocioHeader) {
        if (currentUserRole === 'saas_admin' || currentUserRole === 'superadmin') {
            negocioHeader.style.display = '';
        } else {
            negocioHeader.style.display = 'none';
        }
    }

    if (currentUserRole === 'saas_admin') {
        if (tbody) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="9" class="text-center text-muted" style="padding: 40px;">
                        <i data-lucide="loader" class="animate-spin" style="animation: spin 1s linear infinite; margin-right: 8px;"></i>
                        Cargando ventas de todos los negocios...
                    </td>
                </tr>
            `;
            if (window.lucide) lucide.createIcons();
        }

        try {
            // Fetch stores to map store_id to name
            const { data: stores, error: storesError } = await supabaseClient
                .from('stores')
                .select('id, name');

            if (storesError) throw storesError;

            // Fetch all store states
            const { data: statesList, error: statesError } = await supabaseClient
                .from('store_states')
                .select('store_id, state');

            if (statesError) throw statesError;

            const storeMap = {};
            if (stores) {
                stores.forEach(st => {
                    storeMap[st.id] = st.name;
                });
            }

            let allSales = [];
            if (statesList) {
                statesList.forEach(item => {
                    const storeId = item.store_id;
                    const storeName = storeMap[storeId] || (item.state && item.state.settings && item.state.settings.storeName) || 'Bigtech';
                    if (item.state && Array.isArray(item.state.sales)) {
                        item.state.sales.forEach(sale => {
                            allSales.push({
                                ...sale,
                                storeName: storeName,
                                storeId: storeId,
                                storeSettings: item.state.settings
                            });
                        });
                    }
                });
            }

            // Assign to global state.sales so that filtering/pagination/exporting works seamlessly
            state.sales = allSales;
        } catch (err) {
            console.error("Error al cargar el historial global de ventas:", err);
            if (tbody) {
                tbody.innerHTML = `
                    <tr>
                        <td colspan="9" class="text-center text-danger" style="padding: 40px;">
                            Error al cargar el historial de ventas: ${err.message}
                        </td>
                    </tr>
                `;
            }
            return;
        }
    }

    renderHistoryTable();
    if (typeof mpRevisarCobrosSinVenta === 'function') mpRevisarCobrosSinVenta();
}

function renderHistoryTable() {
    const searchVal = document.getElementById('history-search').value.toLowerCase();
    const startVal = document.getElementById('history-filter-start').value;
    const endVal = document.getElementById('history-filter-end').value;
    const statusVal = document.getElementById('history-filter-status').value;
    const tbody = document.getElementById('history-table-body');
    
    // Determine colspan based on role (9 for saas_admin and superadmin, 8 for others)
    const showNegocio = (currentUserRole === 'saas_admin' || currentUserRole === 'superadmin');
    const totalCols = showNegocio ? 9 : 8;

    const filtered = state.sales.filter(s => {
        const matchesSearch = s.id.toLowerCase().includes(searchVal) ||
            s.customerName.toLowerCase().includes(searchVal);

        const matchesStatus = !statusVal || s.status === statusVal;

        let matchesDates = true;
        if (startVal) {
            const startDate = new Date(startVal);
            startDate.setHours(0, 0, 0, 0);
            matchesDates = matchesDates && (new Date(s.date) >= startDate);
        }
        if (endVal) {
            const endDate = new Date(endVal);
            endDate.setHours(23, 59, 59, 999);
            matchesDates = matchesDates && (new Date(s.date) <= endDate);
        }

        return matchesSearch && matchesStatus && matchesDates;
    }).sort((a, b) => new Date(b.date) - new Date(a.date)); // Sort desc (recent first)

    const totalItems = filtered.length;
    const totalPages = Math.ceil(totalItems / itemsPerPage) || 1;
    if (historyPage > totalPages) historyPage = totalPages;

    const startIdx = (historyPage - 1) * itemsPerPage;
    const endIdx = startIdx + itemsPerPage;
    const pageItems = filtered.slice(startIdx, endIdx);

    if (pageItems.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="${totalCols}" class="text-center text-muted" style="padding: 40px;">
                    No se encontraron transacciones registradas.
                </td>
            </tr>
        `;
        document.getElementById('history-pagination').innerHTML = '';
        return;
    }

    let rowsHtml = '';
    pageItems.forEach(s => {
        const itemsCount = s.items.reduce((sum, item) => sum + item.quantity, 0);

        let statusBadge = 'success';
        let statusText = 'Completada';
        if (s.status === 'voided') {
            statusBadge = 'danger';
            statusText = 'Anulada';
        }

        let fiscalBadgeHtml = '';
        if (s.estado_fiscal === 'emitido') {
            const letra = s.letra_comprobante ? ` ${s.letra_comprobante}` : '';
            fiscalBadgeHtml = `
                <div style="font-size: 11px; margin-top: 5px; color: var(--success); font-weight: 600;">
                    📄 Factura${letra}: ${s.nro_comprobante}
                </div>
            `;
            const nc = s.nota_credito;
            if (nc && nc.estado === 'emitida') {
                fiscalBadgeHtml += `
                <div style="font-size: 11px; margin-top: 3px; color: var(--danger); font-weight: 600;">
                    ↩️ Nota de Crédito${nc.letra ? ' ' + nc.letra : ''}: ${nc.nro}
                </div>`;
            } else if (s.status === 'voided' && nc && nc.estado === 'pendiente') {
                fiscalBadgeHtml += `
                <div style="font-size: 11px; margin-top: 3px; color: var(--warning); display: flex; align-items: center; justify-content: center; gap: 4px; font-weight: 600;">
                    <span>⚠️ Nota de crédito pendiente</span>
                    <button class="btn btn-secondary btn-icon-only" style="padding: 1px 3px; font-size: 9px; height: auto; width: auto; min-width: 0;" onclick="event.stopPropagation(); retryCreditNote('${s.id}')" title="Reintentar Nota de Crédito">
                        <i data-lucide="refresh-cw" style="width: 10px; height: 10px;"></i>
                    </button>
                </div>`;
            }
        } else if (s.estado_fiscal === 'cancelado') {
            fiscalBadgeHtml = `
                <div style="font-size: 11px; margin-top: 5px; color: var(--text-muted); font-weight: 600;">
                    Factura no emitida (venta anulada)
                </div>
            `;
        } else if (s.estado_fiscal === 'pendiente') {
            fiscalBadgeHtml = `
                <div style="font-size: 11px; margin-top: 5px; color: var(--warning); display: flex; align-items: center; justify-content: center; gap: 4px; font-weight: 600;">
                    <span>⚠️ Pendiente</span>
                    <button class="btn btn-secondary btn-icon-only" style="padding: 1px 3px; font-size: 9px; height: auto; width: auto; min-width: 0;" onclick="event.stopPropagation(); retryInvoicing('${s.id}')" title="Reintentar Facturar">
                        <i data-lucide="refresh-cw" style="width: 10px; height: 10px;"></i>
                    </button>
                </div>
            `;
        }

        rowsHtml += `
            <tr>
                <td style="font-weight: 700; color: var(--primary);">${s.id}</td>
                <td>${new Date(s.date).toLocaleString('es-ES')}</td>
                ${showNegocio ? `<td>${s.storeName || (state.settings && state.settings.storeName) || 'Bigtech'}</td>` : ''}
                <td style="font-weight: 500;">${s.customerName}</td>
                <td>${itemsCount} artículos</td>
                <td class="text-right" style="font-weight: 700;">${state.settings.currency}${s.total.toFixed(2)}</td>
                <td>${typeof getSalePaymentLabel === 'function' ? getSalePaymentLabel(s, true) : getPaymentMethodLabel(s.paymentMethod, true)}${s.mercadoPago ? `
                    <div style="font-size: 11px; margin-top: 3px; color: #0284c7; font-weight: 600;" title="Cobrado con QR de Mercado Pago">QR · Op. ${String(s.mercadoPago.payment_id || s.mercadoPago.order_id).replace(/[^A-Za-z0-9_-]/g, '')}</div>` : ''}${(() => {
                    const dev = s.mercadoPago && s.mercadoPago.devolucion;
                    if (s.status !== 'voided' || !dev) return '';
                    if (dev.estado === 'devuelta') return `<div style="font-size: 11px; margin-top: 2px; color: var(--danger); font-weight: 600;">↩️ Dinero devuelto</div>`;
                    return `<div style="font-size: 11px; margin-top: 2px; color: var(--warning); font-weight: 600; display: flex; align-items: center; gap: 4px;">
                        <span>⚠️ Devolución pendiente</span>
                        <button class="btn btn-secondary btn-icon-only" style="padding: 1px 3px; font-size: 9px; height: auto; width: auto; min-width: 0;" onclick="event.stopPropagation(); retryRefundMp('${s.id}')" title="Reintentar devolución por Mercado Pago">
                            <i data-lucide="refresh-cw" style="width: 10px; height: 10px;"></i>
                        </button></div>`;
                })()}</td>
                <td class="text-center">
                    <span class="badge badge-${statusBadge}">${statusText}</span>
                    ${fiscalBadgeHtml}
                </td>
                <td class="text-center">
                    <button class="btn btn-secondary" onclick="viewSaleDetail('${s.id}')">
                        <i data-lucide="eye" style="width:13px; height:13px;"></i> Detalle
                    </button>
                </td>
            </tr>
        `;
    });
    tbody.innerHTML = rowsHtml;

    document.getElementById('history-pagination').innerHTML = `
        <span>Mostrando registros ${startIdx + 1}-${Math.min(endIdx, totalItems)} de ${totalItems}</span>
        <div class="flex-align-center" style="gap: 8px;">
            <button class="btn btn-secondary btn-icon-only" onclick="changeHistoryPage(-1)" ${historyPage === 1 ? 'disabled' : ''}><i data-lucide="chevron-left" style="width:14px; height:14px;"></i></button>
            <span>Pág. ${historyPage} de ${totalPages}</span>
            <button class="btn btn-secondary btn-icon-only" onclick="changeHistoryPage(1)" ${historyPage === totalPages ? 'disabled' : ''}><i data-lucide="chevron-right" style="width:14px; height:14px;"></i></button>
        </div>
    `;

    if (window.lucide) lucide.createIcons();
}

window.changeHistoryPage = function (delta) {
    historyPage += delta;
    renderHistoryTable();
};

window.retryInvoicing = async function (saleId) {
    const sale = state.sales.find(s => s.id === saleId);
    if (!sale) return;
    
    if (sale.status === 'voided') {
        alert("La venta está anulada: no se puede facturar.");
        return;
    }
    if (sale.estado_fiscal !== 'pendiente') {
        alert("Esta venta no tiene una facturación pendiente.");
        return;
    }

    const confirmRetry = confirm(`¿Deseas reintentar la facturación electrónica de la venta ${saleId}?`);
    if (!confirmRetry) return;

    try {
        const fiscalConfig = await loadFiscalConfig();
        if (!fiscalConfig || !fiscalConfig.cuit) {
            throw new Error("No hay configuración fiscal cargada para esta tienda. Por favor confígurala en Ajustes.");
        }

        const result = await facturador.emitirComprobante(sale, fiscalConfig);
        if (result.success) {
            sale.estado_fiscal = "emitido";
            sale.nro_comprobante = result.nroComprobante;
            sale.cae = result.cae;
            sale.cae_vto = result.caeFchVto;
            sale.letra_comprobante = result.letra || null;
            sale.cbte_tipo = result.cbteTipo || null;
            sale.receptor_fiscal = result.receptor || null;
            sale.importes_fiscales = result.importes || null;
            sale.emisor_fiscal = result.emisor || null;
            delete sale.error_fiscal;
            
            await saveDatabase();
            alert("¡Facturación electrónica emitida con éxito!\nCAE: " + result.cae);
            
            renderHistory();
            if (activeReceiptId === saleId) {
                viewSaleDetail(saleId);
            }
        } else {
            throw new Error(result.error || "Error desconocido.");
        }
    } catch (err) {
        alert("Error al reintentar facturación: " + err.message);
        sale.error_fiscal = err.message;
        await saveDatabase();
        renderHistory();
    }
};

/**
 * Emite la nota de crédito que anula la factura de una venta anulada.
 * Guarda el resultado en sale.nota_credito ({ estado: 'emitida' | 'pendiente', ... }).
 */
async function emitirNotaCreditoDeVenta(sale) {
    try {
        const fiscalConfig = await loadFiscalConfig();
        if (!fiscalConfig || !fiscalConfig.cuit) {
            throw new Error("No hay configuración fiscal cargada para esta tienda.");
        }
        if (!window.facturador || typeof facturador.emitirNotaCredito !== 'function') {
            throw new Error("El facturador no está disponible.");
        }
        const result = await facturador.emitirNotaCredito(sale, fiscalConfig);
        if (!result.success) throw new Error(result.error || "Error desconocido.");
        sale.nota_credito = {
            estado: 'emitida',
            nro: result.nroComprobante,
            cae: result.cae,
            cae_vto: result.caeFchVto,
            cbte_tipo: result.cbteTipo,
            letra: result.letra,
            fecha: new Date().toISOString()
        };
    } catch (err) {
        sale.nota_credito = { estado: 'pendiente', error: err.message, fecha: new Date().toISOString() };
    }
    await saveDatabase();
    renderHistory();
    return sale.nota_credito;
}

window.retryCreditNote = async function (saleId) {
    const sale = state.sales.find(s => s.id === saleId);
    if (!sale) return;
    if (sale.status !== 'voided' || sale.estado_fiscal !== 'emitido' || (sale.nota_credito && sale.nota_credito.estado === 'emitida')) {
        alert("Esta venta no tiene una nota de crédito pendiente.");
        return;
    }
    if (!confirm(`¿Deseas reintentar la nota de crédito de la venta ${saleId}?`)) return;
    const nc = await emitirNotaCreditoDeVenta(sale);
    if (nc.estado === 'emitida') {
        alert(`Nota de crédito emitida: ${nc.nro}\nCAE: ${nc.cae}`);
    } else {
        alert("No se pudo emitir la nota de crédito: " + nc.error);
    }
};

window.viewSaleDetail = function (saleId) {
    const sale = state.sales.find(s => s.id === saleId);
    if (!sale) return;

    activeReceiptId = saleId;

    // Hide/show refund button depending on status and role
    const voidBtn = document.getElementById('receipt-void-btn');
    if (sale.status === 'voided' || currentUserRole === 'saas_admin' || currentUserRole === 'superadmin') {
        voidBtn.style.display = 'none';
    } else {
        voidBtn.style.display = 'inline-flex';
    }

    const container = document.getElementById('receipt-modal-content');
    container.innerHTML = renderReceipt(sale, sale.storeSettings || state.settings);

    openModal('modal-receipt');
};

// Void a sale (returns products back to stock; if it was invoiced, issues the credit note)
async function voidSale() {
    if (!activeReceiptId) return;

    const sale = state.sales.find(s => s.id === activeReceiptId);
    if (!sale || sale.status === 'voided') return;

    const facturada = sale.estado_fiscal === 'emitido';
    const aviso = facturada
        ? `\n\nLa venta tiene la factura ${sale.nro_comprobante}: se emitirá una NOTA DE CRÉDITO en ARCA para anularla.`
        : '';
    if (confirm(`¿Estás seguro de que deseas ANULAR la venta ${activeReceiptId}? Se devolverán los artículos al stock del inventario.${aviso}`)) {
        // Cobrada con QR de Mercado Pago: ¿devolver el dinero automáticamente?
        let devolverMp = false;
        if (sale.mercadoPago && sale.mercadoPago.order_id && sale.mercadoPago.estado === 'aprobado') {
            const currency = (state.settings && state.settings.currency) || '$';
            devolverMp = confirm(`La venta se cobró con QR de Mercado Pago (${currency}${(Number(sale.mercadoPago.amount) || 0).toFixed(2)}).\n\n¿Devolverle el dinero al cliente ahora por Mercado Pago?\n\nAceptar = devolver ahora\nCancelar = no devolver (lo resolvés vos)`);
        }
        // Return products to inventory
        sale.items.forEach(item => {
            const prod = state.products.find(p => p.id === item.id);
            if (prod) {
                if (prod.isCombo && prod.components) {
                    prod.components.forEach(comp => {
                        const compProd = state.products.find(p => p.id === comp.id);
                        if (compProd) {
                            compProd.stock = Math.round((compProd.stock + (comp.quantity * item.quantity)) * 1000) / 1000;
                        }
                    });
                } else if (item.variantId && (sale.stockSource || 'local') !== 'wholesale' && applyVariantStockDelta(prod, item.variantId, item.quantity)) {
                    // Stock devuelto a la combinación talle/color original
                } else {
                    prod.stock = Math.round((prod.stock + item.quantity) * 1000) / 1000;
                }
            }
        });

        // Deduct points and revert Cuenta Corriente debt from customer
        if (sale.customerId) {
            const customer = state.customers.find(c => c.id === sale.customerId);
            if (customer) {
                const pointsToDeduct = Math.floor(sale.total / 100);
                customer.points = Math.max(0, customer.points - pointsToDeduct);

                const salePayments = typeof getSalePayments === 'function'
                    ? getSalePayments(sale)
                    : [{ method: sale.paymentMethod || 'cash', amount: Number(sale.total) || 0 }];
                const voidCreditAmount = Math.round(
                    salePayments.filter(p => p.method === 'credit').reduce((sum, p) => sum + p.amount, 0) * 100
                ) / 100;
                if (voidCreditAmount > 0) {
                    customer.deuda = Math.round(((customer.deuda || 0) - voidCreditAmount) * 100) / 100;
                    if (!customer.ctaCteMovements) customer.ctaCteMovements = [];
                    customer.ctaCteMovements.push({
                        id: `cc_void_${Date.now()}`,
                        date: new Date().toISOString(),
                        type: 'void',
                        amount: voidCreditAmount,
                        saleId: sale.id,
                        description: sale.paymentMethod === 'mixed'
                            ? `Anulación de Venta Pago Mixto - Parte Cta. Cte. #${sale.id}`
                            : `Anulación de Venta #${sale.id}`
                    });
                }
            }
        }

        sale.status = 'voided';
        // Factura que nunca salió: ya no hay que reintentarla
        if (sale.estado_fiscal === 'pendiente') sale.estado_fiscal = 'cancelado';

        const saleId = activeReceiptId;
        saveDatabase();
        closeModal('modal-receipt');
        renderHistory();
        if (typeof renderCustomers === 'function') renderCustomers();
        playScanSound('fail');
        const mensajes = [`Venta ${saleId} anulada con éxito. Stock devuelto.`];
        if (!facturada && !devolverMp) {
            alert(mensajes[0]);
            return;
        }
        if (devolverMp) {
            const dev = await devolverPagoMpDeVenta(sale);
            mensajes.push(dev.estado === 'devuelta'
                ? `Dinero devuelto al cliente por Mercado Pago.`
                : `⚠️ No se pudo devolver el dinero por Mercado Pago: ${dev.error}\nQueda pendiente: reintentalo desde el Historial de Ventas.`);
        }
        if (facturada) {
            const nc = await emitirNotaCreditoDeVenta(sale);
            mensajes.push(nc.estado === 'emitida'
                ? `Nota de crédito ${nc.letra || ''} emitida: ${nc.nro}\nCAE: ${nc.cae}`
                : `⚠️ No se pudo emitir la nota de crédito: ${nc.error}\nQueda pendiente: reintentala desde el Historial de Ventas.`);
        }
        alert(mensajes.join('\n\n'));
    }
}

/**
 * Devuelve el cobro con QR de Mercado Pago de una venta anulada.
 * Guarda el resultado en sale.mercadoPago.devolucion ({ estado: 'devuelta' | 'pendiente', ... }).
 */
async function devolverPagoMpDeVenta(sale) {
    const r = typeof invocarMercadoPago === 'function'
        ? await invocarMercadoPago('refund_order', { order_id: sale.mercadoPago.order_id, sale_id: sale.id })
        : { ok: false, error: 'Mercado Pago no disponible.' };
    sale.mercadoPago.devolucion = r.ok && r.refunded
        ? { estado: 'devuelta', monto: Number(r.refunded_amount) || Number(sale.mercadoPago.amount) || 0, fecha: new Date().toISOString() }
        : { estado: 'pendiente', error: r.error || 'Mercado Pago no confirmó la devolución.', fecha: new Date().toISOString() };
    await saveDatabase();
    renderHistory();
    return sale.mercadoPago.devolucion;
}

window.retryRefundMp = async function (saleId) {
    const sale = state.sales.find(s => s.id === saleId);
    if (!sale || sale.status !== 'voided' || !sale.mercadoPago || (sale.mercadoPago.devolucion && sale.mercadoPago.devolucion.estado === 'devuelta')) {
        alert('Esta venta no tiene una devolución de Mercado Pago pendiente.');
        return;
    }
    const currency = (state.settings && state.settings.currency) || '$';
    if (!confirm(`¿Devolver ${currency}${(Number(sale.mercadoPago.amount) || 0).toFixed(2)} al cliente por Mercado Pago (venta ${saleId})?`)) return;
    const dev = await devolverPagoMpDeVenta(sale);
    alert(dev.estado === 'devuelta' ? 'Dinero devuelto al cliente por Mercado Pago.' : 'No se pudo devolver: ' + dev.error);
};

