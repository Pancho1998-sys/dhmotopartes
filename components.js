/* ==========================================================================
   DHMotopartes - Dynamic Components Module
   ========================================================================== */

/**
 * Renders an interactive SVG line chart showing recent sales trends.
 * @param {string} containerId - ID of the container element
 * @param {Array<{date: string, total: number}>} data - Sales data for last 7 days
 * @param {string} currency - Currency symbol
 */
function renderSalesChart(containerId, data, currency = '$') {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (!data || data.length === 0) {
        container.innerHTML = `
            <div class="empty-state-small">
                <i data-lucide="bar-chart-3"></i>
                <p>Sin datos de ventas disponibles para graficar.</p>
            </div>
        `;
        if (window.lucide) lucide.createIcons();
        return;
    }

    const width = 800;
    const height = 360;
    const paddingLeft = 60;
    const paddingRight = 30;
    const paddingTop = 30;
    const paddingBottom = 40;

    const chartWidth = width - paddingLeft - paddingRight;
    const chartHeight = height - paddingTop - paddingBottom;

    // Find min and max totals
    const totals = data.map(d => d.total);
    const maxVal = Math.max(...totals, 100); // Guard against divide-by-zero or flat 0 values
    const minVal = 0;

    // Generate Points
    const points = data.map((item, index) => {
        const x = paddingLeft + (index * (chartWidth / (data.length - 1 || 1)));
        // Map y (SVG coordinates start from top-left, so we subtract from height)
        const y = paddingTop + chartHeight - ((item.total / maxVal) * chartHeight);
        return { x, y, value: item.total, date: item.date };
    });

    // Create polyline coordinates string
    const linePointsStr = points.map(p => `${p.x},${p.y}`).join(' ');
    
    // Create fill path points string (closing the loop at the bottom)
    const firstPoint = points[0];
    const lastPoint = points[points.length - 1];
    const fillPointsStr = `${firstPoint.x},${paddingTop + chartHeight} ${linePointsStr} ${lastPoint.x},${paddingTop + chartHeight}`;

    // Generate Y grid lines values
    const gridLines = [];
    const divisions = 4;
    for (let i = 0; i <= divisions; i++) {
        const val = minVal + (maxVal - minVal) * (i / divisions);
        const y = paddingTop + chartHeight - ((val / maxVal) * chartHeight);
        gridLines.push({ y, value: val });
    }

    // SVG templates
    let svgHtml = `
        <svg viewBox="0 0 ${width} ${height}" class="sales-svg-chart" style="width:100%; height:100%; overflow:visible;">
            <defs>
                <linearGradient id="chart-fill-gradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="var(--primary)" stop-opacity="0.35" />
                    <stop offset="100%" stop-color="var(--primary)" stop-opacity="0.0" />
                </linearGradient>
                <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
                    <feDropShadow dx="0" dy="4" stdDeviation="4" flood-color="var(--primary)" flood-opacity="0.2"/>
                </filter>
            </defs>
            
            <!-- Grid Lines & Y Axis Labels -->
            <g class="chart-grid">
    `;

    gridLines.forEach(line => {
        svgHtml += `
            <line x1="${paddingLeft}" y1="${line.y}" x2="${width - paddingRight}" y2="${line.y}" stroke="var(--border-color)" stroke-width="1" stroke-dasharray="4,4" />
            <text x="${paddingLeft - 10}" y="${line.y + 4}" fill="var(--text-muted)" font-size="11" font-weight="500" font-family="var(--font-body)" text-anchor="end">${currency}${line.value.toFixed(0)}</text>
        `;
    });

    svgHtml += `</g>
            
            <!-- Area Gradient Fill -->
            <polygon points="${fillPointsStr}" fill="url(#chart-fill-gradient)" />
            
            <!-- Main Polyline Stroke -->
            <polyline points="${linePointsStr}" fill="none" stroke="var(--primary)" stroke-width="3" filter="url(#shadow)" stroke-linecap="round" stroke-linejoin="round" />
            
            <!-- X Axis Labels -->
            <g class="chart-axis-x">
    `;

    points.forEach(p => {
        svgHtml += `
            <text x="${p.x}" y="${height - paddingBottom + 22}" fill="var(--text-muted)" font-size="11.5" font-weight="600" font-family="var(--font-title)" text-anchor="middle">${p.date}</text>
        `;
    });

    svgHtml += `</g>
            
            <!-- Data Interactive Circles -->
            <g class="chart-dots">
    `;

    points.forEach(p => {
        svgHtml += `
            <g class="chart-dot-group">
                <circle cx="${p.x}" cy="${p.y}" r="5" fill="var(--bg-card)" stroke="var(--primary)" stroke-width="3" class="chart-marker-dot" style="cursor:pointer; transition: r 0.15s ease;" />
                <circle cx="${p.x}" cy="${p.y}" r="12" fill="transparent" style="cursor:pointer;" onmouseenter="showChartTooltip(event, '${currency}${p.value.toFixed(2)}')" onmouseleave="hideChartTooltip()" />
            </g>
        `;
    });

    svgHtml += `
            </g>
        </svg>
        <div id="chart-tooltip" class="chart-tooltip-el" style="position: absolute; display: none; background: var(--bg-sidebar); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 5px 10px; font-size: 11px; font-weight: bold; color: #fff; pointer-events: none; transform: translate(-50%, -100%); margin-top: -10px; box-shadow: var(--shadow-md); z-index: 10;"></div>
    `;

    container.innerHTML = svgHtml;
}

// Global functions for SVG tooltip handling
window.showChartTooltip = function(event, text) {
    const tooltip = document.getElementById('chart-tooltip');
    if (!tooltip) return;
    
    // Find container bounding client
    const container = tooltip.parentElement;
    const rect = container.getBoundingClientRect();
    
    // Calculate relative coordinates
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    
    tooltip.style.left = `${x}px`;
    tooltip.style.top = `${y}px`;
    tooltip.textContent = text;
    tooltip.style.display = 'block';
    
    // Animate target circle
    const group = event.target.parentElement;
    const dot = group.querySelector('.chart-marker-dot');
    if (dot) dot.setAttribute('r', '7');
};

window.hideChartTooltip = function() {
    const tooltip = document.getElementById('chart-tooltip');
    if (tooltip) tooltip.style.display = 'none';
    
    const dots = document.querySelectorAll('.chart-marker-dot');
    dots.forEach(d => d.setAttribute('r', '5'));
};

/**
 * Creates HTML for a product card inside the POS catalog grid.
 * @param {Object} product - The product object
 * @param {string} currency - Store currency symbol
 * @returns {string} HTML string
 */
function createPOSProductCard(product, currency = '$', priceKey = 'price', stockSource = 'local') {
    const stock = (product.isCombo && typeof window.getComboStock === 'function') 
        ? window.getComboStock(product, stockSource) 
        : (stockSource === 'wholesale' ? (product.stockWholesale || 0) : product.stock);
        
    const isOutOfStock = stock <= 0;
    const cardClass = isOutOfStock ? 'prod-card out-of-stock' : 'prod-card';
    
    let stockClass = 'stock-badge-ok';
    let stockText = `${stock} disp.`;
    
    const minThreshold = stockSource === 'wholesale' 
        ? (product.stockMinWholesale !== undefined ? product.stockMinWholesale : 5) 
        : product.stockMin;

    if (stock <= 0) {
        stockClass = 'stock-badge-out';
        stockText = 'Agotado';
    } else if (stock <= minThreshold) {
        stockClass = 'stock-badge-low';
        stockText = `Stock Bajo (${stock})`;
    }

    // Fallback image helper
    const imagePlaceholder = product.image ? 
        `<img src="${product.image}" alt="${product.name}" style="width: 100%; height: 100%; object-fit: cover; border-radius: var(--radius-md);" onerror="this.innerHTML='<i data-lucide=\\'image\\'></i>'; this.style.display='none'; this.nextElementSibling.style.display='block';">` : '';
    
    const iconStyle = product.image ? 'display: none;' : '';

    let displayedPrice = product.price;
    if (priceKey === 'priceWholesale') {
        displayedPrice = parseFloat(product.priceWholesale) || product.price;
    }

    const comboBadge = product.isCombo ? `<span class="badge badge-primary" style="position: absolute; top: 8px; right: 8px; font-size: 10px; z-index: 10; padding: 2px 6px; background-color: var(--primary); color: #fff; border-radius: var(--radius-sm); font-weight: bold; box-shadow: 0 2px 4px rgba(0,0,0,0.2);">Combo</span>` : '';
    const fractionalBadge = product.isFractional ? `<span class="badge badge-fractional" style="position: absolute; top: 8px; right: ${product.isCombo ? '65px' : '8px'}; font-size: 10px; z-index: 10; padding: 2px 6px; background-color: #0284c7; color: #fff; border-radius: var(--radius-sm); font-weight: 600; box-shadow: 0 2px 4px rgba(0,0,0,0.2);"><i data-lucide="scale" style="width:10px; height:10px; vertical-align:middle; margin-right:2px;"></i>Fraccional</span>` : '';

    return `
        <div class="${cardClass}" data-id="${product.id}" onclick="${isOutOfStock ? '' : `addCartItem('${product.id}')`}" style="position: relative;">
            ${comboBadge}
            ${fractionalBadge}
            <span class="prod-card-sku">${product.sku}</span>
            <div class="prod-card-image">
                ${imagePlaceholder}
                <div class="fallback-icon" style="${iconStyle}">
                    <i data-lucide="${product.category === 'Herramientas' ? 'wrench' : 'package'}"></i>
                </div>
            </div>
            <div class="prod-card-info">
                <span class="prod-card-cat">${product.category}</span>
                <h4 class="prod-card-title" title="${product.name}">${product.name}</h4>
                <div class="prod-card-footer">
                    <span class="prod-card-price">${currency}${displayedPrice.toFixed(2)}</span>
                    <span class="prod-card-stock ${stockClass}">${stockText}</span>
                </div>
            </div>
        </div>
    `;
}

/**
 * Generates the thermal ticket HTML structure.
 * @param {Object} sale - Sale transaction data
 * @param {Object} settings - Store settings
 * @returns {string} HTML string
 */
function renderReceipt(sale, settings) {
    const currency = settings.currency || '$';
    
    // Render custom logo if set
    const logoHtml = settings.logo ? `
        <div style="text-align: center; margin-bottom: 10px;">
            <img src="${settings.logo}" style="max-height: 50px; max-width: 150px; object-fit: contain;" alt="Logo">
        </div>
    ` : '';
    
    let itemsRows = '';
    sale.items.forEach(item => {
        const itemTotal = item.price * item.quantity;
        itemsRows += `
            <tr>
                <td colspan="3">${item.name}</td>
            </tr>
            <tr>
                <td style="padding-left: 10px;">${item.quantity} x ${currency}${item.price.toFixed(2)}</td>
                <td style="text-align: right;">${currency}${itemTotal.toFixed(2)}</td>
            </tr>
        `;
    });

    const subtotal = sale.subtotal;
    const tax = sale.tax;
    const discount = sale.discount;
    const total = sale.total;
    
    // Status header for voided transactions
    const voidedHeader = sale.status === 'voided' ? `
        <div style="border: 2px solid #ef4444; color: #ef4444; padding: 6px; text-align: center; font-weight: bold; margin-bottom: 12px; font-size: 14px;">
            !!! VENTA ANULADA !!!<br>
            REMBOLSO PROCESADO
        </div>
    ` : '';

    return `
        <div class="ticket-wrapper">
            ${voidedHeader}
            <div class="ticket-header">
                ${logoHtml}
                <div class="ticket-title">${settings.storeName}</div>
                <div style="font-size: 11px;">${settings.storeAddress}</div>
                <div style="font-size: 11px;">Tel: ${settings.storePhone}</div>
            </div>
            
            <div class="ticket-info">
                <div><strong>Folio:</strong> ${sale.id}</div>
                <div><strong>Fecha:</strong> ${new Date(sale.date).toLocaleString('es-ES')}</div>
                <div><strong>Cliente:</strong> ${String(sale.customerName || 'Consumidor Final').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>
                <div><strong>Atendido por:</strong> Administrador</div>
            </div>
            
            <hr class="ticket-divider">
            
            <table class="ticket-table">
                <thead>
                    <tr>
                        <th style="text-align: left;">Artículos</th>
                        <th style="text-align: right; width: 80px;">Subtotal</th>
                    </tr>
                </thead>
                <tbody>
                    ${itemsRows}
                </tbody>
            </table>
            
            <hr class="ticket-divider">
            
            <div class="ticket-totals">
                <div>Subtotal: ${currency}${subtotal.toFixed(2)}</div>
                ${discount > 0 ? `<div>Descuento: -${currency}${discount.toFixed(2)}</div>` : ''}
                <div>IVA (${settings.storeTax}%): ${currency}${tax.toFixed(2)}</div>
                ${(sale.cardSurcharge || 0) > 0 ? `<div>Recargo Tarjeta (10%): +${currency}${sale.cardSurcharge.toFixed(2)}</div>` : ''}
                <div style="font-size: 14px; font-weight: bold; margin-top: 4px;">
                    TOTAL: ${currency}${total.toFixed(2)}
                </div>
            </div>
            
            <hr class="ticket-divider" style="margin-top: 12px;">
            
            <div class="ticket-info" style="margin-top: 6px;">
                ${(() => {
                    const payments = getSalePayments(sale);
                    const isMixed = sale.paymentMethod === 'mixed' || payments.length > 1;
                    if (isMixed && payments.length > 0) {
                        const hasCash = payments.some(p => p.method === 'cash');
                        const changeVal = Number(sale.changeReturned) || 0;
                        const cashReceivedVal = Number(sale.cashReceived !== undefined ? sale.cashReceived : sale.amountReceived) || 0;
                        return `
                            <div><strong>Método de Pago:</strong> Pago Mixto</div>
                            <div style="margin: 3px 0 4px 0; padding-left: 8px; border-left: 2px solid #999;">
                                ${payments.map(p => `<div>• ${getPaymentMethodLabel(p.method)}: ${currency}${p.amount.toFixed(2)}</div>`).join('')}
                            </div>
                            ${hasCash && changeVal > 0 ? `
                                <div><strong>Efectivo Recibido:</strong> ${currency}${cashReceivedVal.toFixed(2)}</div>
                                <div><strong>Cambio Entregado:</strong> ${currency}${changeVal.toFixed(2)}</div>
                            ` : ''}
                        `;
                    }
                    return `
                        <div><strong>Método de Pago:</strong> ${getPaymentMethodLabel(sale.paymentMethod)}</div>
                        ${sale.paymentMethod === 'cash' ? `
                            <div><strong>Efectivo Recibido:</strong> ${currency}${(Number(sale.amountReceived) || 0).toFixed(2)}</div>
                            <div><strong>Cambio Entregado:</strong> ${currency}${(Number(sale.changeReturned) || 0).toFixed(2)}</div>
                        ` : ''}
                    `;
                })()}
                ${sale.mercadoPago ? `<div><strong>Op. Mercado Pago:</strong> ${String(sale.mercadoPago.payment_id || sale.mercadoPago.order_id).replace(/[^A-Za-z0-9_-]/g, '')}${sale.mercadoPago.devolucion && sale.mercadoPago.devolucion.estado === 'devuelta' ? ' (dinero devuelto)' : ''}</div>` : ''}
            </div>
            
            ${(() => {
                let fiscalHtml = '';
                if (sale.estado_fiscal === 'emitido') {
                    fiscalHtml = renderFiscalReceiptBlock(sale, currency);
                } else if (sale.estado_fiscal === 'pendiente') {
                    fiscalHtml = `
                        <hr class="ticket-divider" style="margin-top: 12px; border-top: 1px dashed var(--border-color);">
                        <div class="ticket-info" style="font-family: monospace; font-size: 11px; text-align: center; line-height: 1.4; color: var(--warning); background-color: rgba(255, 255, 255, 0.02); padding: 8px; border-radius: 4px;">
                            <div style="font-weight: bold; font-size: 12px; margin-bottom: 4px;">COMPROBANTE PENDIENTE</div>
                            <div>Pendiente de autorización fiscal.</div>
                        </div>
                    `;
                }
                return fiscalHtml;
            })()}
            
            <div class="ticket-footer">
                <p style="font-weight: bold; margin-bottom: 6px;">¡Gracias por su compra!</p>
                <div style="margin-top: 12px; font-size: 10px; color: #555;">Desarrollado por Bigtech v1.0.0</div>
            </div>
        </div>
    `;
}

/**
 * Bloque fiscal del comprobante impreso: letra y código, emisor, receptor,
 * IVA (discriminado en la A, contenido en la B), CAE con vencimiento y QR de ARCA.
 * Las ventas facturadas antes de guardar estos datos muestran lo que tengan.
 */
function renderFiscalReceiptBlock(sale, currency) {
    const RF = (typeof window !== 'undefined' && window.ReglasFiscales) || null;
    const esc = (t) => String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const money = (n) => `${currency}${(Number(n) || 0).toFixed(2)}`;
    const letra = sale.letra_comprobante || '';
    const codigo = sale.cbte_tipo ? String(sale.cbte_tipo).padStart(3, '0') : '';
    const emisor = sale.emisor_fiscal || null;
    const receptor = sale.receptor_fiscal || null;
    const imp = sale.importes_fiscales || null;
    const condEmisor = { RI: 'IVA Responsable Inscripto', MT: 'Responsable Monotributo', EX: 'IVA Sujeto Exento' };

    const letraHtml = letra ? `
        <div style="display: flex; align-items: center; justify-content: center; gap: 10px; margin-bottom: 6px;">
            <div style="border: 2px solid currentColor; width: 34px; height: 34px; display: flex; align-items: center; justify-content: center; font-size: 22px; font-weight: bold;">${esc(letra)}</div>
            <div style="text-align: left;">
                <div style="font-weight: bold; font-size: 13px;">FACTURA ${esc(letra)}</div>
                <div style="font-size: 10px;">Cód. ${esc(codigo)}</div>
            </div>
        </div>` : `<div style="font-weight: bold; font-size: 12px; margin-bottom: 4px;">COMPROBANTE FISCAL</div>`;

    const emisorHtml = emisor ? `
        <div>CUIT: ${esc(emisor.cuit)} · ${esc(condEmisor[emisor.iva_condition] || '')}</div>` : '';

    let receptorHtml = '';
    if (receptor) {
        const condNombre = RF ? RF.condIvaNombre(receptor.condIva) : '';
        const doc = Number(receptor.docTipo) !== 99 && receptor.docNro
            ? `${RF ? RF.docTipoNombre(receptor.docTipo) : 'Doc.'}: ${esc(receptor.docNro)}` : '';
        receptorHtml = `
            <div style="margin-top: 4px; text-align: left;">
                <div><strong>Receptor:</strong> ${esc(receptor.nombre || 'Consumidor Final')}</div>
                ${doc ? `<div>${doc}</div>` : ''}
                <div>Cond. IVA: ${esc(condNombre)}</div>
            </div>`;
    }

    let ivaHtml = '';
    if (imp && letra === 'A') {
        ivaHtml = `
            <div style="margin-top: 4px; text-align: left;">
                <div>Neto gravado: ${money(imp.imp_neto)}</div>
                ${(imp.iva || []).map(a => `<div>IVA ${esc(RF ? RF.alicuotaDe(a.id).nombre : a.id)}: ${money(a.importe)}</div>`).join('')}
                ${imp.imp_op_ex ? `<div>Exento: ${money(imp.imp_op_ex)}</div>` : ''}
            </div>`;
    } else if (imp && letra === 'B') {
        // Régimen de Transparencia Fiscal al Consumidor: IVA contenido
        ivaHtml = `<div style="margin-top: 4px; text-align: left;">IVA contenido: ${money(imp.imp_iva)}</div>`;
    }

    let qrHtml = '';
    try {
        const url = RF ? RF.urlQrArca(sale) : null;
        if (url && typeof qrcode === 'function') {
            const qr = qrcode(0, 'M');
            qr.addData(url);
            qr.make();
            qrHtml = `<div class="ticket-qr" style="margin-top: 6px;">${qr.createImgTag(3, 4, 'Código QR de ARCA')}</div>`;
        }
    } catch (e) { /* sin QR: el resto del comprobante sigue */ }

    return `
        <hr class="ticket-divider" style="margin-top: 12px; border-top: 1px dashed var(--border-color);">
        <div class="ticket-info ticket-fiscal" style="font-family: monospace; font-size: 11px; text-align: center; line-height: 1.4; padding: 8px; border-radius: 4px;">
            ${letraHtml}
            ${emisorHtml}
            <div><strong>Comprobante:</strong> ${esc(sale.nro_comprobante)}</div>
            ${receptorHtml}
            ${ivaHtml}
            <div style="margin-top: 4px;"><strong>CAE:</strong> ${esc(sale.cae)}</div>
            <div><strong>Vto. CAE:</strong> ${esc(sale.cae_vto)}</div>
            ${qrHtml}
            <div style="font-size: 9px; margin-top: 4px; color: var(--text-muted);">Comprobante Autorizado por ARCA (ex-AFIP)</div>
        </div>
        ${renderCreditNoteReceiptBlock(sale, esc)}
    `;
}

// Venta anulada con factura: datos de la nota de crédito que la anuló (o aviso si está pendiente)
function renderCreditNoteReceiptBlock(sale, esc) {
    if (sale.status !== 'voided') return '';
    const nc = sale.nota_credito;
    const box = 'font-family: monospace; font-size: 11px; text-align: center; line-height: 1.4; padding: 8px; border-radius: 4px; margin-top: 6px; border: 1px dashed currentColor;';
    if (nc && nc.estado === 'emitida') {
        const codigo = nc.cbte_tipo ? ` · Cód. ${esc(String(nc.cbte_tipo).padStart(3, '0'))}` : '';
        return `
        <div class="ticket-info ticket-nota-credito" style="${box}">
            <div style="font-weight: bold; font-size: 12px;">NOTA DE CRÉDITO ${esc(nc.letra || '')}${codigo}</div>
            <div>Anula la factura ${esc(sale.nro_comprobante)}</div>
            <div><strong>Comprobante:</strong> ${esc(nc.nro)}</div>
            <div><strong>CAE:</strong> ${esc(nc.cae)}</div>
            <div><strong>Vto. CAE:</strong> ${esc(nc.cae_vto)}</div>
        </div>`;
    }
    return `
        <div class="ticket-info ticket-nota-credito" style="${box} color: var(--warning);">
            <div style="font-weight: bold; font-size: 12px;">VENTA ANULADA</div>
            <div>Nota de crédito pendiente de emitir.</div>
        </div>`;
}

function getSalePayments(sale) {
    if (!sale) return [];
    if (Array.isArray(sale.payments) && sale.payments.length > 0) {
        return sale.payments
            .map(p => ({
                method: p.method === 'mp' ? 'mercadopago' : (p.method || 'cash'),
                amount: Number(p.amount) || 0
            }))
            .filter(p => p.amount > 0);
    }
    const pm = sale.paymentMethod === 'mp' ? 'mercadopago' : (sale.paymentMethod || 'cash');
    return [{ method: pm, amount: Number(sale.total) || 0 }];
}

function getPaymentMethodLabel(method, short = false) {
    switch (method) {
        case 'cash': return 'Efectivo';
        case 'card': return short ? 'Tarjeta' : 'Tarjeta Crédito/Débito';
        case 'transfer': return short ? 'Transferencia' : 'Transferencia Bancaria';
        case 'mercadopago':
        case 'mp':
            return 'Mercado Pago';
        case 'credit': return short ? 'Cta. Cte.' : 'Cuenta Corriente';
        case 'mixed': return short ? 'Mixto' : 'Pago Mixto';
        default: return method || 'Otro';
    }
}

function getSalePaymentLabel(sale, short = false, currency = '$') {
    if (!sale) return 'Otro';
    const payments = getSalePayments(sale);
    if (sale.paymentMethod === 'mixed' || payments.length > 1) {
        if (payments.length === 0) return getPaymentMethodLabel('mixed', short);
        if (short) {
            return payments.map(p => getPaymentMethodLabel(p.method, true)).join(' + ');
        }
        return `Pago Mixto (${payments.map(p => `${getPaymentMethodLabel(p.method, true)}: ${currency}${p.amount.toFixed(2)}`).join(' + ')})`;
    }
    return getPaymentMethodLabel(sale.paymentMethod, short);
}

if (typeof window !== 'undefined') {
    window.getSalePayments = getSalePayments;
    window.getPaymentMethodLabel = getPaymentMethodLabel;
    window.getSalePaymentLabel = getSalePaymentLabel;
}

/**
 * Creates HTML for a product card inside the public catalog grid.
 * @param {Object} product - The product object
 * @param {string} currency - Store currency symbol
 * @returns {string} HTML string
 */
function createCatalogProductCard(product, currency = '$') {
    const isOutOfStock = product.stock <= 0;
    const cardClass = isOutOfStock ? 'prod-card out-of-stock' : 'prod-card';
    
    let stockClass = 'stock-badge-ok';
    let stockText = `${product.stock} disp.`;
    
    if (product.stock <= 0) {
        stockClass = 'stock-badge-out';
        stockText = 'Agotado';
    } else if (product.stock <= product.stockMin) {
        stockClass = 'stock-badge-low';
        stockText = `Stock Bajo (${product.stock})`;
    }

    const imagePlaceholder = product.image ? 
        `<img src="${product.image}" alt="${product.name}" style="width: 100%; height: 100%; object-fit: cover; border-radius: var(--radius-md);" onerror="this.innerHTML='<i data-lucide=\\'image\\'></i>'; this.style.display='none'; this.nextElementSibling.style.display='block';">` : '';
    
    const iconStyle = product.image ? 'display: none;' : '';

    const addBtnHtml = isOutOfStock ? 
        `<button class="btn btn-secondary small w-full" style="margin-top: 8px; cursor: not-allowed;" disabled>Sin Stock</button>` :
        `<button class="btn btn-primary small w-full" style="margin-top: 8px;" onclick="event.stopPropagation(); addCatalogCartItem('${product.id}')"><i data-lucide="plus" style="width:12px; height:12px; display:inline-block; vertical-align:middle; margin-right:4px;"></i>Agregar</button>`;

    const wholesalePrice = parseFloat(product.priceWholesale !== undefined ? product.priceWholesale : product.priceDiscount) || 0;
    const hasWholesale = wholesalePrice > 0 && wholesalePrice < product.price;

    const wholesaleHtml = hasWholesale ? `
        <div class="prod-card-wholesale-box">
            <span class="wholesale-price-badge">
                <i data-lucide="tag" style="width:11px; height:11px; vertical-align:middle; margin-right:3px;"></i>
                Mayorista: <strong>${currency}${wholesalePrice.toFixed(2)}</strong>
            </span>
            <span class="wholesale-min-note">(a partir de 5 unidades)</span>
        </div>
    ` : '';

    return `
        <div class="${cardClass}" data-id="${product.id}" onclick="${isOutOfStock ? '' : `addCatalogCartItem('${product.id}')`}">
            <span class="prod-card-sku">${product.sku}</span>
            <div class="prod-card-image">
                ${imagePlaceholder}
                <div class="fallback-icon" style="${iconStyle}">
                    <i data-lucide="${product.category === 'Herramientas' ? 'wrench' : 'package'}"></i>
                </div>
            </div>
            <div class="prod-card-info">
                <span class="prod-card-cat">${product.category}</span>
                <h4 class="prod-card-title" title="${product.name}">${product.name}</h4>
                <div class="prod-card-footer" style="margin-bottom: 4px;">
                    <span class="prod-card-price">${currency}${product.price.toFixed(2)}</span>
                    <span class="prod-card-stock ${stockClass}">${stockText}</span>
                </div>
                ${wholesaleHtml}
                ${addBtnHtml}
            </div>
        </div>
    `;
}
