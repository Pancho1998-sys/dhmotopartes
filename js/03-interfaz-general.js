/* ==========================================================================
   Routing
   ========================================================================== */
function initRouter() {
    // If no hash, default to dashboard
    if (!window.location.hash) {
        window.location.hash = '#dashboard';
    }
    handleRoute();
}

function handleRoute() {
    const hash = window.location.hash || '#dashboard';
    const views = ['dashboard', 'pos', 'inventario', 'clientes', 'proveedores', 'historial', 'reportes', 'caja', 'metricas', 'configuracion', 'saas', 'catalogo'];

    // Parse target view
    let targetView = hash.replace('#', '');

    if (!views.includes(targetView)) return;

    // Fullscreen and Preview Banner handling for Catalog
    const banner = document.getElementById('catalog-preview-banner');
    if (targetView === 'catalogo') {
        document.body.classList.add('catalog-fullscreen');
        if (banner) banner.style.display = 'flex';
    } else {
        document.body.classList.remove('catalog-fullscreen');
        if (banner) banner.style.display = 'none';
    }

    // Route protection for cajero (en la nube también puede entrar al Inventario:
    // ver productos y, con el código del administrador, crear/editar/eliminar)
    document.body.classList.toggle('role-cajero', currentUserRole === 'cajero');
    // El costo está oculto para el cajero: que no bloquee el formulario (queda el valor actual, o 0 si es nuevo)
    const prodCostInput = document.getElementById('prod-cost');
    if (prodCostInput) prodCostInput.required = currentUserRole !== 'cajero';
    const cashierCanSeeInventory = typeof isCloudStoreSession === 'function' && isCloudStoreSession();
    if (currentUserRole === 'cajero' && targetView !== 'pos' && targetView !== 'catalogo' &&
        !(targetView === 'inventario' && cashierCanSeeInventory)) {
        window.location.hash = '#pos';
        return;
    }

    // Route protection for saas_admin
    if (currentUserRole === 'saas_admin') {
        const forbiddenViewsForSaaSAdmin = ['pos', 'inventario', 'clientes', 'proveedores', 'caja', 'reportes', 'metricas', 'configuracion'];
        if (forbiddenViewsForSaaSAdmin.includes(targetView)) {
            window.location.hash = '#dashboard';
            return;
        }
    }

    // Hide/Show backups configuration panel dynamically based on role
    if (targetView === 'configuracion') {
        const backupPanel = document.getElementById('config-respaldo-panel');
        if (backupPanel) {
            if (currentUserRole === 'saas_admin') {
                backupPanel.style.display = 'none';
            } else {
                backupPanel.style.display = ''; // Restore default
            }
        }
        syncFiscalSettingsInputs();
        if (typeof renderMpSettings === 'function') renderMpSettings();
    }

    // Toggle active link in sidebar
    document.querySelectorAll('.sidebar-nav a').forEach(link => {
        link.classList.remove('active');
        if (link.getAttribute('href') === hash) {
            link.classList.add('active');
        }
    });

    // Toggle active view container
    document.querySelectorAll('.app-view').forEach(view => {
        view.classList.remove('active-view');
        if (view.id === `view-${targetView}`) {
            view.classList.add('active-view');
        }
    });

    // Update Header Title
    const titleMap = {
        'dashboard': 'Panel de Control',
        'pos': 'Punto de Venta (POS)',
        'inventario': 'Control de Inventario',
        'clientes': 'Clientes CRM',
        'proveedores': 'Gestión de Proveedores',
        'historial': 'Historial de Ventas',
        'reportes': 'Reportes y Métricas',
        'caja': 'Control de Caja y Movimientos',
        'metricas': 'Métricas y Rendimiento',
        'configuracion': 'Configuración del Sistema',
        'saas': 'Panel SaaS Global',
        'catalogo': 'Catálogo de Clientes'
    };

    document.getElementById('page-title').textContent = titleMap[targetView] || 'DHMotopartes';

    // Close sidebar on mobile after choosing a link
    document.getElementById('app-sidebar').classList.remove('mobile-open');

    // Perform route-specific re-renders
    if (targetView === 'dashboard') {
        renderDashboard();
    } else if (targetView === 'pos') {
        renderPOS();
        if (window.innerWidth > 768 && !getActiveModalId()) {
            setTimeout(() => focusPOSSearch(false), 60);
        }
    } else if (targetView === 'inventario') {
        renderInventory();
    } else if (targetView === 'clientes') {
        renderCustomers();
    } else if (targetView === 'proveedores') {
        renderSuppliers();
    } else if (targetView === 'historial') {
        renderHistory();
    } else if (targetView === 'reportes') {
        renderReports();
    } else if (targetView === 'caja') {
        renderCaja();
    } else if (targetView === 'metricas') {
        renderMetricas();
    } else if (targetView === 'catalogo') {
        renderCatalog();
    } else if (targetView === 'saas') {
        if (currentUserRole === 'saas_admin') {
            loadSaasStores();
        } else {
            alert("No tienes permisos para acceder a esta sección.");
            window.location.hash = '#dashboard';
        }
    }
}

/* ==========================================================================
   Audio Synthesis Beeps
   ========================================================================== */
function playScanSound(type = 'success') {
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);

        if (type === 'success') {
            osc.frequency.setValueAtTime(1000, ctx.currentTime); // High pitched beep
            gain.gain.setValueAtTime(0.08, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08); // very short
            osc.start(ctx.currentTime);
            osc.stop(ctx.currentTime + 0.08);
        } else if (type === 'warning') {
            osc.frequency.setValueAtTime(600, ctx.currentTime); // Alert chime
            gain.gain.setValueAtTime(0.1, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
            osc.start(ctx.currentTime);
            osc.stop(ctx.currentTime + 0.15);
        } else {
            osc.frequency.setValueAtTime(250, ctx.currentTime); // Low pitch fail buzz
            gain.gain.setValueAtTime(0.12, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
            osc.start(ctx.currentTime);
            osc.stop(ctx.currentTime + 0.25);
        }
    } catch (e) {
        console.warn("Web Audio API is not supported or blocked by browser permissions", e);
    }
}

/* ==========================================================================
   Global Event Listeners Setup
   ========================================================================== */
function setupEventListeners() {
    // Sidebar Toggle (Mobile & Desktop)
    const sidebarToggleBtn = document.getElementById('sidebar-toggle-btn');
    if (sidebarToggleBtn) {
        sidebarToggleBtn.addEventListener('click', () => {
            const sidebar = document.getElementById('app-sidebar');
            if (window.innerWidth <= 768) {
                sidebar.classList.add('mobile-open');
            } else {
                sidebar.classList.toggle('collapsed');
                localStorage.setItem('sidebar-collapsed', sidebar.classList.contains('collapsed'));
            }
        });
    }

    const sidebarCloseBtn = document.getElementById('sidebar-close-btn');
    if (sidebarCloseBtn) {
        sidebarCloseBtn.addEventListener('click', () => {
            document.getElementById('app-sidebar').classList.remove('mobile-open');
        });
    }

    // Apply saved sidebar collapsed state on load (for desktop)
    const isCollapsed = localStorage.getItem('sidebar-collapsed') === 'true';
    const sidebar = document.getElementById('app-sidebar');
    if (isCollapsed && window.innerWidth > 768 && sidebar) {
        sidebar.classList.add('collapsed');
    }

    // Theme Toggle
    document.getElementById('theme-toggle-btn').addEventListener('click', toggleTheme);
    document.getElementById('theme-btn-dark').addEventListener('click', () => applyThemeMode('dark'));
    document.getElementById('theme-btn-light').addEventListener('click', () => applyThemeMode('light'));

    // Theme Accent Pickers
    document.getElementById('accent-pickers-container').addEventListener('click', (e) => {
        if (e.target.classList.contains('color-dot')) {
            document.querySelectorAll('.color-dot').forEach(d => d.classList.remove('active'));
            e.target.classList.add('active');
            applyAccentTheme(e.target.dataset.color);
        }
    });

    // Close modal triggers
    document.querySelectorAll('[data-close-modal]').forEach(btn => {
        btn.addEventListener('click', () => {
            const modalId = btn.getAttribute('data-close-modal');
            closeModal(modalId);
        });
    });

    // POS Search & Clear Inputs
    const posSearchInput = document.getElementById('pos-search-input');
    const posClearSearch = document.getElementById('pos-clear-search');
    const debouncedRenderPOSGrid = debounce(renderPOSProductGrid, 120);
    posSearchInput.addEventListener('input', () => {
        if (posSearchInput.value) {
            posClearSearch.style.display = 'block';
        } else {
            posClearSearch.style.display = 'none';
        }
        posPage = 1; // Reset to page 1 on search
        debouncedRenderPOSGrid();
    });
    posSearchInput.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            movePOSCardSelection(1);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            movePOSCardSelection(-1);
        } else if (e.key === 'Escape') {
            if (!getActiveModalId() && posSearchInput.value) {
                e.preventDefault();
                e.stopPropagation();
                clearPOSSearch(true);
            }
        } else if (e.key === 'Enter') {
            const isLikelyHardwareScan = !e.ctrlKey && !e.altKey && !e.metaKey && barcodeBuffer.trim().length >= 3 && (Date.now() - lastKeyTime <= 50);
            if (!isLikelyHardwareScan) {
                e.preventDefault();
                e.stopPropagation();
                addSelectedPOSProductFromSearch(e.ctrlKey);
            }
        }
    });
    posClearSearch.addEventListener('click', () => {
        clearPOSSearch(true);
    });

    // POS Cart Action Buttons
    document.getElementById('cart-clear-btn').addEventListener('click', clearCart);
    document.getElementById('cart-apply-discount-btn').addEventListener('click', () => openModal('modal-discount'));
    document.getElementById('cart-checkout-btn').addEventListener('click', openCheckoutModal);

    // Fractional Product Modal Listeners
    const fracAmountBtn = document.getElementById('fractional-mode-amount-btn');
    const fracQtyBtn = document.getElementById('fractional-mode-qty-btn');
    const fracAmountInput = document.getElementById('fractional-input-amount');
    const fracQtyInput = document.getElementById('fractional-input-qty');
    const fracConfirmBtn = document.getElementById('fractional-confirm-btn');
    const fracConfirmCheckoutBtn = document.getElementById('fractional-confirm-checkout-btn');

    if (fracAmountBtn) fracAmountBtn.addEventListener('click', () => window.setFractionalMode('amount'));
    if (fracQtyBtn) fracQtyBtn.addEventListener('click', () => window.setFractionalMode('qty'));
    if (fracAmountInput) {
        fracAmountInput.addEventListener('input', window.recalcFractional);
        fracAmountInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                window.confirmFractionalSale(e.ctrlKey);
            }
        });
    }
    if (fracQtyInput) {
        fracQtyInput.addEventListener('input', window.recalcFractional);
        fracQtyInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                window.confirmFractionalSale(e.ctrlKey);
            }
        });
    }
    if (fracConfirmBtn) fracConfirmBtn.addEventListener('click', () => window.confirmFractionalSale(false));
    if (fracConfirmCheckoutBtn) fracConfirmCheckoutBtn.addEventListener('click', () => window.confirmFractionalSale(true));

    // Price List and Customer selection auto-switch listeners in POS
    const cartPriceListSelect = document.getElementById('cart-price-list-select');
    const cartStockSourceSelect = document.getElementById('cart-stock-source-select');

    if (cartPriceListSelect) {
        cartPriceListSelect.addEventListener('change', () => {
            if (cartStockSourceSelect) {
                cartStockSourceSelect.value = cartPriceListSelect.value === 'priceWholesale' ? 'wholesale' : 'local';
            }
            window.changeCartPriceList();
        });
    }

    if (cartStockSourceSelect) {
        cartStockSourceSelect.addEventListener('change', () => {
            renderCart();
            renderPOSProductGrid();
        });
    }

    const cartCustomerSelect = document.getElementById('cart-customer-select');
    if (cartCustomerSelect) {
        cartCustomerSelect.addEventListener('change', () => {
            const customerId = cartCustomerSelect.value;
            if (customerId !== "0") {
                const customer = state.customers.find(c => c.id === customerId);
                if (customer && customer.defaultPriceList && cartPriceListSelect) {
                    let defaultList = customer.defaultPriceList;
                    if (defaultList === 'priceDiscount') defaultList = 'priceWholesale';
                    cartPriceListSelect.value = defaultList;
                    if (cartStockSourceSelect) {
                        cartStockSourceSelect.value = defaultList === 'priceWholesale' ? 'wholesale' : 'local';
                    }
                    window.changeCartPriceList();
                }
            }
        });
    }

    // Discount Save
    document.getElementById('discount-save-btn').addEventListener('click', applyCartDiscount);
    const discountValueInput = document.getElementById('discount-value');
    if (discountValueInput) {
        discountValueInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                applyCartDiscount();
            }
        });
    }

    // Customer Add Button in POS
    document.getElementById('pos-add-customer-btn').addEventListener('click', () => {
        document.getElementById('customer-modal-title').textContent = "Registrar Cliente Nuevo";
        document.getElementById('customer-id-field').value = "";
        document.getElementById('customer-form').reset();
        const dniInput = document.getElementById('cust-dni');
        if (dniInput) {
            dniInput.readOnly = false;
            dniInput.required = false;
        }
        const debtInput = document.getElementById('cust-initial-debt');
        if (debtInput) debtInput.value = '0.00';
        openModal('modal-customer');
    });

    // Customer Save Form
    document.getElementById('customer-form').addEventListener('submit', saveCustomer);

    if (typeof poblarSelectsFiscalesCliente === 'function') poblarSelectsFiscalesCliente();
    const docTipoSelect = document.getElementById('cust-doc-tipo');
    if (docTipoSelect) {
        docTipoSelect.addEventListener('change', () => {
            const dniInput = document.getElementById('cust-dni');
            if (dniInput) {
                if (docTipoSelect.value === '99') {
                    dniInput.value = '0';
                    dniInput.readOnly = true;
                    dniInput.required = false;
                } else {
                    if (dniInput.value === '0') dniInput.value = '';
                    dniInput.readOnly = false;
                    dniInput.required = false;
                }
            }
        });
    }

    // Checkout Processing Listeners
    document.getElementById('checkout-confirm-btn').addEventListener('click', processCheckout);
    document.getElementById('checkout-cash-received').addEventListener('input', calculateChange);

    // Quick Cash container
    document.getElementById('quick-cash-container').addEventListener('click', (e) => {
        if (e.target.classList.contains('quick-cash-btn')) {
            const val = parseFloat(e.target.dataset.amount);
            document.getElementById('checkout-cash-received').value = val;
            calculateChange();
        }
    });

    // Checkout Method Switch
    document.getElementById('checkout-method-selector').addEventListener('click', (e) => {
        const btn = e.target.closest('.method-btn');
        if (btn) {
            selectCheckoutMethod(btn.dataset.method);
        }
    });

    // Mixed Payment Listeners
    const mixedSplitHalfBtn = document.getElementById('mixed-split-half-btn');
    if (mixedSplitHalfBtn) {
        mixedSplitHalfBtn.addEventListener('click', splitMixedHalfAndHalf);
    }
    const mixedAddRowBtn = document.getElementById('mixed-add-row-btn');
    if (mixedAddRowBtn) {
        mixedAddRowBtn.addEventListener('click', addMixedPaymentRow);
    }
    const mixedCashReceivedEl = document.getElementById('checkout-mixed-cash-received');
    if (mixedCashReceivedEl) {
        mixedCashReceivedEl.addEventListener('input', recalculateMixedPayments);
    }

    // Inventory View Listeners
    const btnReceptionAi = document.getElementById('btn-reception-ai');
    if (btnReceptionAi) {
        btnReceptionAi.addEventListener('click', () => {
            openReceptionAiModal();
        });
    }
    initReceptionAiListeners();

    document.getElementById('inventory-add-product-btn').addEventListener('click', () => {
        document.getElementById('product-modal-title').textContent = isVariantsFeatureAllowedForStore() ? "Registrar Nuevo Producto" : "Registrar Nuevo Repuesto";
        document.getElementById('product-id-field').value = "";
        document.getElementById('product-form').reset();
        document.getElementById('prod-sku').readOnly = false;

        // Reset simple/combo product type UI
        const typeSimple = document.getElementById('prod-type-simple');
        if (typeSimple) typeSimple.checked = true;
        const typeCombo = document.getElementById('prod-type-combo');
        if (typeCombo) typeCombo.checked = false;
        const stockInput = document.getElementById('prod-stock');
        if (stockInput) {
            stockInput.readOnly = false;
        }
        const stockWholesaleInput = document.getElementById('prod-stock-wholesale');
        if (stockWholesaleInput) {
            stockWholesaleInput.readOnly = false;
        }
        const comboSection = document.getElementById('combo-components-section');
        if (comboSection) comboSection.style.display = 'none';
        tempComboComponents = [];
        window.updateComboComponentsTable();
        window.setVariantsEditorState(false, []);

        // Reset image selector UI
        tempProductImageBase64 = "";
        const fileRadio = document.getElementById('prod-image-src-file');
        if (fileRadio) fileRadio.checked = true;
        const dropzone = document.getElementById('prod-image-dropzone');
        if (dropzone) dropzone.style.display = 'flex';
        const urlGroup = document.getElementById('prod-image-url-group');
        if (urlGroup) urlGroup.style.display = 'none';
        const previewContainer = document.getElementById('prod-image-preview-container');
        if (previewContainer) previewContainer.style.display = 'none';
        const fileInput = document.getElementById('prod-image-file-input');
        if (fileInput) fileInput.value = "";

        openModal('modal-product');
    });

    document.getElementById('product-form').addEventListener('submit', saveProduct);
    initVariantsEditorListeners();

    const btnGenerateSku = document.getElementById('btn-generate-sku');
    if (btnGenerateSku) {
        btnGenerateSku.addEventListener('click', () => {
            const skuInput = document.getElementById('prod-sku');
            if (skuInput && !skuInput.readOnly) {
                skuInput.value = generateUniqueProductSku();
                skuInput.focus();
            }
        });
    }

    // Combo Type Switcher Listeners
    const typeSimple = document.getElementById('prod-type-simple');
    const typeCombo = document.getElementById('prod-type-combo');
    const stockInput = document.getElementById('prod-stock');
    const stockWholesaleInput = document.getElementById('prod-stock-wholesale');
    const comboSection = document.getElementById('combo-components-section');

    if (typeSimple && typeCombo) {
        const toggleType = () => {
            if (typeCombo.checked) {
                if (stockInput) {
                    stockInput.value = 0;
                    stockInput.readOnly = true;
                }
                if (stockWholesaleInput) {
                    stockWholesaleInput.value = 0;
                    stockWholesaleInput.readOnly = true;
                }
                if (comboSection) {
                    comboSection.style.display = 'block';
                    // Scroll to bottom of modal-body to reveal search magnifying glass
                    const modalBody = comboSection.closest('.modal-body');
                    if (modalBody) {
                        setTimeout(() => {
                            modalBody.scrollTop = modalBody.scrollHeight;
                        }, 150);
                    }
                }
                window.updateComboComponentsTable();
            } else {
                if (stockInput) {
                    stockInput.readOnly = false;
                }
                if (stockWholesaleInput) {
                    stockWholesaleInput.readOnly = false;
                }
                if (comboSection) comboSection.style.display = 'none';
            }
        };
        typeSimple.addEventListener('change', toggleType);
        typeCombo.addEventListener('change', toggleType);
    }

    // Combo Components Search Listener
    const comboSearchInput = document.getElementById('combo-search-input');
    if (comboSearchInput) {
        comboSearchInput.addEventListener('input', window.handleComboSearch);
    }

    // Combo Apply Suggested Prices
    const applyBtn = document.getElementById('combo-apply-suggested-btn');
    if (applyBtn) {
        applyBtn.addEventListener('click', () => {
            const cost = parseFloat(applyBtn.dataset.cost) || 0;
            const price = parseFloat(applyBtn.dataset.price) || 0;
            const wholesale = parseFloat(applyBtn.dataset.wholesale) || 0;
            document.getElementById('prod-cost').value = cost.toFixed(2);
            document.getElementById('prod-price').value = price.toFixed(2);
            document.getElementById('prod-price-wholesale').value = wholesale.toFixed(2);
        });
    }

    const debouncedRenderInventoryTable = debounce(renderInventoryTable, 150);
    document.getElementById('inventory-search').addEventListener('input', debouncedRenderInventoryTable);
    document.getElementById('inventory-filter-category').addEventListener('change', renderInventoryTable);
    document.getElementById('inventory-filter-stock').addEventListener('change', renderInventoryTable);

    // Customers View Search
    const debouncedRenderCustomersTable = debounce(renderCustomersTable, 150);
    document.getElementById('customers-search').addEventListener('input', debouncedRenderCustomersTable);
    document.getElementById('customers-add-btn').addEventListener('click', () => {
        document.getElementById('customer-modal-title').textContent = "Registrar Cliente Nuevo";
        document.getElementById('customer-id-field').value = "";
        document.getElementById('customer-form').reset();
        const dniInput = document.getElementById('cust-dni');
        if (dniInput) {
            dniInput.readOnly = false;
            dniInput.required = false;
        }
        const debtInput = document.getElementById('cust-initial-debt');
        if (debtInput) debtInput.value = '0.00';
        openModal('modal-customer');
    });

    // Suppliers View Search & Actions
    const debouncedRenderSuppliersTable = debounce(renderSuppliersTable, 150);
    const suppSearchInput = document.getElementById('suppliers-search');
    if (suppSearchInput) {
        suppSearchInput.addEventListener('input', debouncedRenderSuppliersTable);
    }
    const suppAddBtn = document.getElementById('suppliers-add-btn');
    if (suppAddBtn) {
        suppAddBtn.addEventListener('click', () => {
            document.getElementById('supplier-modal-title').textContent = "Registrar Proveedor Nuevo";
            document.getElementById('supplier-id-field').value = "";
            document.getElementById('supplier-form').reset();
            openModal('modal-supplier');
        });
    }
    const suppForm = document.getElementById('supplier-form');
    if (suppForm) {
        suppForm.addEventListener('submit', saveSupplier);
    }
    const suppPayForm = document.getElementById('supplier-payment-form');
    if (suppPayForm) {
        suppPayForm.addEventListener('submit', processSupplierPayment);
    }

    // History View Search & Filters
    const debouncedRenderHistoryTable = debounce(renderHistoryTable, 150);
    document.getElementById('history-search').addEventListener('input', debouncedRenderHistoryTable);
    document.getElementById('history-filter-start').addEventListener('change', renderHistoryTable);
    document.getElementById('history-filter-end').addEventListener('change', renderHistoryTable);
    document.getElementById('history-filter-status').addEventListener('change', renderHistoryTable);

    // Receipt Actions
    document.getElementById('receipt-print-btn').addEventListener('click', () => {
        window.print();
    });
    document.getElementById('receipt-void-btn').addEventListener('click', voidSale);

    // Settings Store Form
    document.getElementById('settings-store-form').addEventListener('submit', saveSettings);

    // Settings Fiscal Form (ARCA)
    const settingsFiscalForm = document.getElementById('settings-fiscal-form');
    if (settingsFiscalForm) {
        settingsFiscalForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const cuit = document.getElementById('set-fiscal-cuit').value;
            const pos = document.getElementById('set-fiscal-pos').value;
            const iva = document.getElementById('set-fiscal-iva').value;
            const env = document.getElementById('set-fiscal-env').value;
            const cert = document.getElementById('set-fiscal-cert').value;
            const key = document.getElementById('set-fiscal-key').value;
            const umbralEl = document.getElementById('set-fiscal-umbral-cf');
            if (umbralEl) {
                const umbral = parseFloat(umbralEl.value);
                state.settings.fiscalUmbralConsumidorFinal = umbral > 0 ? umbral : null;
                saveDatabase();
            }
            
            try {
                const saveBtn = settingsFiscalForm.querySelector('button[type="submit"]');
                const originalHtml = saveBtn.innerHTML;
                saveBtn.disabled = true;
                saveBtn.innerHTML = '⌛ Guardando...';
                
                await saveFiscalConfig(cuit, pos, iva, env, cert, key);
                
                alert("¡Configuración fiscal guardada con éxito!");
                saveBtn.disabled = false;
                saveBtn.innerHTML = originalHtml;
            } catch (err) {
                alert("Error al guardar la configuración fiscal: " + err.message);
                console.error(err);
            }
        });
    }

    // Cash Movement Listeners
    document.getElementById('caja-add-inflow-btn').addEventListener('click', () => {
        document.getElementById('caja-movement-modal-title').textContent = "Registrar Ingreso de Caja";
        document.getElementById('caja-movement-type-field').value = "inflow";
        document.getElementById('caja-movement-form').reset();
        const destSelect = document.getElementById('caja-movement-destination');
        if (destSelect) {
            destSelect.value = currentCashScope === 'wholesale' ? 'wholesale' : 'local';
        }
        openModal('modal-caja-movement');
    });

    document.getElementById('caja-add-outflow-btn').addEventListener('click', () => {
        document.getElementById('caja-movement-modal-title').textContent = "Registrar Egreso de Caja";
        document.getElementById('caja-movement-type-field').value = "outflow";
        document.getElementById('caja-movement-form').reset();
        const destSelect = document.getElementById('caja-movement-destination');
        if (destSelect) {
            destSelect.value = currentCashScope === 'wholesale' ? 'wholesale' : 'local';
        }
        openModal('modal-caja-movement');
    });

    document.getElementById('caja-movement-form').addEventListener('submit', saveCajaMovement);
    const debouncedRenderCaja = debounce(() => {
        cajaPage = 1;
        renderCaja();
    }, 150);
    document.getElementById('caja-search').addEventListener('input', debouncedRenderCaja);
    document.getElementById('caja-filter-type').addEventListener('change', () => {
        cajaPage = 1;
        renderCaja();
    });

    const closuresFilterCaja = document.getElementById('closures-filter-caja');
    if (closuresFilterCaja) {
        closuresFilterCaja.addEventListener('change', () => {
            closuresPage = 1;
            renderCierresHistorial();
        });
    }

    // Cierre de Caja Listeners
    const doCloseBtn = document.getElementById('caja-do-close-btn');
    if (doCloseBtn) {
        doCloseBtn.addEventListener('click', openCierreCajaModal);
    }
    const cierreCajaTypeSelect = document.getElementById('cierre-caja-type');
    if (cierreCajaTypeSelect) {
        cierreCajaTypeSelect.addEventListener('change', (e) => {
            if (typeof populateCierreModal === 'function') {
                populateCierreModal(e.target.value);
            }
        });
    }
    const actualCashInput = document.getElementById('cierre-actual-cash');
    if (actualCashInput) {
        actualCashInput.addEventListener('input', updateCierreDifferenceBadge);
    }
    const cierreForm = document.getElementById('cierre-caja-form');
    if (cierreForm) {
        cierreForm.addEventListener('submit', processCierreCaja);
    }

    // Excel Import/Export Listeners
    document.getElementById('inventory-import-excel').addEventListener('change', handleExcelImport);
    document.getElementById('inventory-export-excel').addEventListener('click', exportInventoryExcel);
    document.getElementById('excel-confirm-import-btn').addEventListener('click', confirmExcelImport);
    document.getElementById('excel-download-template-btn').addEventListener('click', downloadExcelTemplate);

    // Data backups & resets
    document.getElementById('data-load-demo-btn').addEventListener('click', async () => {
        if (confirm("¿Estás seguro de que deseas sobrescribir los datos actuales con la base de datos demo de la repuestera?")) {
            window._explicitResetConfirmed = true;
            try {
                loadDemoData();
                syncSettingsInputs(); // sync settings inputs
                renderApp();
                playScanSound('success');
                alert("Base de datos demo cargada con éxito.");
            } finally {
                window._explicitResetConfirmed = false;
            }
        }
    });

    // "Limpieza Total del Sistema" ya no está en Configuración: solo el Administrador SaaS
    // puede ejecutarla desde el Panel SaaS (ver saasResetStore), validado en Supabase.

    document.getElementById('data-export-btn').addEventListener('click', exportJSONBackup);
    document.getElementById('data-import-input').addEventListener('change', importJSONBackup);
    document.getElementById('data-export-csv-btn').addEventListener('click', exportSalesCSV);
    setupAutoBackupListeners();

    // Keyboard Shortcuts (POS & Modals)
    window.addEventListener('keydown', (e) => {
        if (!e || !e.key) return;
        const activeModalId = getActiveModalId();
        const isPosView = isPOSViewActive();

        // Escape: close top modal or clear POS search
        if (e.key === 'Escape') {
            if (activeModalId) {
                e.preventDefault();
                closeModal(activeModalId);
                return;
            }
            if (isPosView) {
                const posInput = document.getElementById('pos-search-input');
                if (posInput && posInput.value) {
                    e.preventDefault();
                    clearPOSSearch(true);
                }
            }
            return;
        }

        // Shortcuts inside Checkout Modal
        if (activeModalId === 'modal-checkout') {
            if (e.altKey) {
                const altMethodMap = {
                    '1': 'cash',
                    '2': 'mercadopago',
                    '3': 'transfer',
                    '4': 'card',
                    '5': 'credit',
                    '6': 'mixed'
                };
                if (altMethodMap[e.key]) {
                    e.preventDefault();
                    selectCheckoutMethod(altMethodMap[e.key]);
                    return;
                }
                if (e.key.toLowerCase() === 'e') {
                    e.preventDefault();
                    fillExactCashAmount();
                    return;
                }
                if (e.key.toLowerCase() === 'f') {
                    e.preventDefault();
                    const emitCb = document.getElementById('checkout-emit-invoice');
                    if (emitCb) {
                        emitCb.checked = !emitCb.checked;
                        emitCb.dispatchEvent(new Event('change'));
                    }
                    return;
                }
            }
            if (e.key === 'Enter' && !e.ctrlKey && !e.altKey && !e.metaKey) {
                const activeEl = document.activeElement;
                const isActionBtn = activeEl && activeEl.tagName === 'BUTTON' && activeEl.id !== 'checkout-confirm-btn';
                const confirmBtn = document.getElementById('checkout-confirm-btn');
                if (!isActionBtn && confirmBtn && !confirmBtn.disabled) {
                    e.preventDefault();
                    processCheckout();
                }
            }
            return;
        }

        // Shortcuts inside Fractional Modal
        if (activeModalId === 'modal-fractional-qty') {
            if (e.altKey && e.key.toLowerCase() === 'm') {
                e.preventDefault();
                if (activeFractionalContext) {
                    window.setFractionalMode(activeFractionalContext.mode === 'amount' ? 'qty' : 'amount');
                }
                return;
            }
            if (e.key === 'Enter' && e.ctrlKey) {
                const confirmCheckoutBtn = document.getElementById('fractional-confirm-checkout-btn');
                if (confirmCheckoutBtn && !confirmCheckoutBtn.disabled) {
                    e.preventDefault();
                    window.confirmFractionalSale(true);
                }
                return;
            }
            return;
        }

        // F9: Print receipt when receipt modal is open
        if (e.key === 'F9' && activeModalId === 'modal-receipt') {
            e.preventDefault();
            window.print();
            return;
        }

        // F1: Toggle POS Keyboard Shortcuts Help
        if (e.key === 'F1') {
            if (activeModalId === 'modal-pos-shortcuts') {
                e.preventDefault();
                closeModal('modal-pos-shortcuts');
                return;
            }
            if (isPosView && !activeModalId) {
                e.preventDefault();
                openModal('modal-pos-shortcuts');
                return;
            }
        }

        // F2: Jump to / Focus POS product search from anywhere (if allowed)
        if (e.key === 'F2' && !activeModalId && currentUserRole !== 'saas_admin') {
            e.preventDefault();
            if (!isPosView) {
                window.location.hash = '#pos';
                setTimeout(() => focusPOSSearch(true), 80);
            } else {
                focusPOSSearch(true);
            }
            return;
        }

        // Remaining POS-only shortcuts when no modal is open
        if (!isPosView || activeModalId) return;

        if (e.key === 'F3') {
            e.preventDefault();
            const custSelect = document.getElementById('cart-customer-select');
            if (custSelect) custSelect.focus();
        } else if (e.key === 'F4') {
            e.preventDefault();
            const priceListSelect = document.getElementById('cart-price-list-select');
            const stockSourceSelect = document.getElementById('cart-stock-source-select');
            if (priceListSelect) {
                const nextList = priceListSelect.value === 'price' ? 'priceWholesale' : 'price';
                priceListSelect.value = nextList;
                if (stockSourceSelect) {
                    stockSourceSelect.value = nextList === 'priceWholesale' ? 'wholesale' : 'local';
                }
                window.changeCartPriceList();
                playScanSound('success');
            }
        } else if (e.key === 'F6') {
            e.preventDefault();
            openModal('modal-discount');
        } else if (e.key === 'F7') {
            e.preventDefault();
            if (state.cart && state.cart.length > 0) {
                const lastItem = state.cart[state.cart.length - 1];
                window.promptCartItemQty(getCartItemKey(lastItem));
            }
        } else if (e.key === 'F8') {
            const checkoutBtn = document.getElementById('cart-checkout-btn');
            if (checkoutBtn && !checkoutBtn.disabled) {
                e.preventDefault();
                openCheckoutModal();
            }
        } else if (e.key === 'F10') {
            e.preventDefault();
            if (state.cart && state.cart.length > 0 && confirm('¿Vaciar todo el carrito actual?')) {
                clearCart();
                focusPOSSearch(false);
            }
        }
    });

    // Select dropdown cardBgType change logic
    const cardBgTypeSelect = document.getElementById('set-card-bg-type');
    const colorGroup = document.getElementById('card-bg-color-group');
    const imageGroup = document.getElementById('card-bg-image-group');

    if (cardBgTypeSelect) {
        cardBgTypeSelect.addEventListener('change', (e) => {
            const val = e.target.value;
            if (colorGroup) colorGroup.style.display = (val === 'color') ? 'block' : 'none';
            if (imageGroup) imageGroup.style.display = (val === 'image') ? 'block' : 'none';
        });
    }

    // Logo Upload Logic
    const logoInput = document.getElementById('brand-logo-input');
    const logoDropzone = document.getElementById('brand-logo-dropzone');
    const logoPreviewContainer = document.getElementById('brand-logo-preview-container');
    const logoPreviewImg = document.getElementById('brand-logo-preview-img');
    const logoRemoveBtn = document.getElementById('brand-logo-remove-btn');

    if (logoDropzone && logoInput) {
        logoDropzone.addEventListener('click', () => logoInput.click());

        logoDropzone.addEventListener('dragover', (e) => {
            e.preventDefault();
            logoDropzone.style.borderColor = 'var(--primary)';
        });
        logoDropzone.addEventListener('dragleave', () => {
            logoDropzone.style.borderColor = '';
        });
        logoDropzone.addEventListener('drop', (e) => {
            e.preventDefault();
            logoDropzone.style.borderColor = '';
            if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                handleLogoFile(e.dataTransfer.files[0]);
            }
        });

        logoInput.addEventListener('change', (e) => {
            if (e.target.files && e.target.files[0]) {
                handleLogoFile(e.target.files[0]);
            }
        });
    }

    function handleLogoFile(file) {
        const reader = new FileReader();
        reader.onload = (event) => {
            tempLogoBase64 = event.target.result;
            if (logoPreviewImg) logoPreviewImg.src = tempLogoBase64;
            if (logoPreviewContainer) logoPreviewContainer.style.display = 'flex';
            if (logoDropzone) logoDropzone.style.display = 'none';
        };
        reader.readAsDataURL(file);
    }

    if (logoRemoveBtn) {
        logoRemoveBtn.addEventListener('click', () => {
            tempLogoBase64 = ""; // Clear
            if (logoInput) logoInput.value = "";
            if (logoPreviewContainer) logoPreviewContainer.style.display = 'none';
            if (logoDropzone) logoDropzone.style.display = 'block';
        });
    }

    // Card BG Image Upload Logic
    const cardBgInput = document.getElementById('card-bg-image-input');
    const cardBgDropzone = document.getElementById('card-bg-dropzone');
    const cardBgPreviewContainer = document.getElementById('card-bg-preview-container');
    const cardBgPreviewImg = document.getElementById('card-bg-preview-img');
    const cardBgRemoveBtn = document.getElementById('card-bg-remove-btn');

    if (cardBgDropzone && cardBgInput) {
        cardBgDropzone.addEventListener('click', () => cardBgInput.click());

        cardBgDropzone.addEventListener('dragover', (e) => {
            e.preventDefault();
            cardBgDropzone.style.borderColor = 'var(--primary)';
        });
        cardBgDropzone.addEventListener('dragleave', () => {
            cardBgDropzone.style.borderColor = '';
        });
        cardBgDropzone.addEventListener('drop', (e) => {
            e.preventDefault();
            cardBgDropzone.style.borderColor = '';
            if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                handleCardBgFile(e.dataTransfer.files[0]);
            }
        });

        cardBgInput.addEventListener('change', (e) => {
            if (e.target.files && e.target.files[0]) {
                handleCardBgFile(e.target.files[0]);
            }
        });
    }

    function handleCardBgFile(file) {
        const reader = new FileReader();
        reader.onload = (event) => {
            tempCardBgImageBase64 = event.target.result;
            if (cardBgPreviewImg) cardBgPreviewImg.src = tempCardBgImageBase64;
            if (cardBgPreviewContainer) cardBgPreviewContainer.style.display = 'flex';
            if (cardBgDropzone) cardBgDropzone.style.display = 'none';
        };
        reader.readAsDataURL(file);
    }

    if (cardBgRemoveBtn) {
        cardBgRemoveBtn.addEventListener('click', () => {
            tempCardBgImageBase64 = ""; // Clear
            if (cardBgInput) cardBgInput.value = "";
            if (cardBgPreviewContainer) cardBgPreviewContainer.style.display = 'none';
            if (cardBgDropzone) cardBgDropzone.style.display = 'block';
        });
    }

    // Public Catalog Listeners
    const btnViewCatalog = document.getElementById('btn-view-public-catalog');
    if (btnViewCatalog) {
        btnViewCatalog.addEventListener('click', () => {
            window.location.hash = '#catalogo';
        });
    }

    const catalogSearchInput = document.getElementById('catalog-search-input');
    if (catalogSearchInput) {
        catalogSearchInput.addEventListener('input', renderCatalogProductGrid);
    }

    // Product Image source toggles (File vs URL)
    const prodImgSrcFile = document.getElementById('prod-image-src-file');
    const prodImgSrcUrl = document.getElementById('prod-image-src-url');
    const prodImgDropzone = document.getElementById('prod-image-dropzone');
    const prodImgUrlGroup = document.getElementById('prod-image-url-group');
    const prodImgFileInput = document.getElementById('prod-image-file-input');
    const prodImgPreviewContainer = document.getElementById('prod-image-preview-container');
    const prodImgPreviewImg = document.getElementById('prod-image-preview-img');
    const prodImgRemoveBtn = document.getElementById('prod-image-remove-btn');

    if (prodImgSrcFile && prodImgSrcUrl) {
        prodImgSrcFile.addEventListener('change', toggleProductImageSource);
        prodImgSrcUrl.addEventListener('change', toggleProductImageSource);
    }

    function toggleProductImageSource() {
        if (prodImgSrcFile.checked) {
            prodImgUrlGroup.style.display = 'none';
            if (tempProductImageBase64) {
                prodImgDropzone.style.display = 'none';
                prodImgPreviewContainer.style.display = 'flex';
            } else {
                prodImgDropzone.style.display = 'flex';
                prodImgPreviewContainer.style.display = 'none';
            }
        } else {
            prodImgUrlGroup.style.display = 'block';
            prodImgDropzone.style.display = 'none';
            prodImgPreviewContainer.style.display = 'none';
        }
    }

    // Dropzone events for product image
    if (prodImgDropzone && prodImgFileInput) {
        prodImgDropzone.addEventListener('click', () => prodImgFileInput.click());

        prodImgDropzone.addEventListener('dragover', (e) => {
            e.preventDefault();
            prodImgDropzone.style.borderColor = 'var(--primary)';
        });
        prodImgDropzone.addEventListener('dragleave', () => {
            prodImgDropzone.style.borderColor = '';
        });
        prodImgDropzone.addEventListener('drop', (e) => {
            e.preventDefault();
            prodImgDropzone.style.borderColor = '';
            if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                handleProductImageFile(e.dataTransfer.files[0]);
            }
        });

        prodImgFileInput.addEventListener('change', (e) => {
            if (e.target.files && e.target.files[0]) {
                handleProductImageFile(e.target.files[0]);
            }
        });
    }

    function handleProductImageFile(file) {
        compressProductImage(file, (compressedBase64) => {
            tempProductImageBase64 = compressedBase64;
            if (prodImgPreviewImg) prodImgPreviewImg.src = tempProductImageBase64;
            if (prodImgPreviewContainer) prodImgPreviewContainer.style.display = 'flex';
            if (prodImgDropzone) prodImgDropzone.style.display = 'none';

            // Show file size information
            const sizeInKb = Math.round((compressedBase64.length * 3 / 4) / 1024);
            const sizeInfo = document.getElementById('prod-image-size-info');
            if (sizeInfo) sizeInfo.textContent = `Optimizado: ~${sizeInKb} KB`;
        });
    }

    if (prodImgRemoveBtn) {
        prodImgRemoveBtn.addEventListener('click', () => {
            tempProductImageBase64 = "";
            if (prodImgFileInput) prodImgFileInput.value = "";
            if (prodImgPreviewContainer) prodImgPreviewContainer.style.display = 'none';
            if (prodImgDropzone) prodImgDropzone.style.display = 'flex';
        });
    }

    // Helper to compress product images using canvas
    function compressProductImage(file, callback) {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                const MAX_WIDTH = 400;
                const MAX_HEIGHT = 400;
                let width = img.width;
                let height = img.height;

                if (width > height) {
                    if (width > MAX_WIDTH) {
                        height *= MAX_WIDTH / width;
                        width = MAX_WIDTH;
                    }
                } else {
                    if (height > MAX_HEIGHT) {
                        width *= MAX_HEIGHT / height;
                        height = MAX_HEIGHT;
                    }
                }

                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);

                // Export to compressed JPEG
                const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
                callback(dataUrl);
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    }
}

/* ==========================================================================
   Barcode Listener (Hardware USB/Bluetooth Keyboard Emulators)
   ========================================================================== */
function setupBarcodeListener() {
    window.addEventListener('keydown', (e) => {
        if (!e || !e.key) return;

        // Exclude inputs that are not the POS search bar.
        const activeEl = document.activeElement;
        if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT')) {
            if (activeEl.id !== 'pos-search-input') {
                return; // User is actively typing in a form or another modal, ignore barcode intercept
            }
        }

        const currentTime = Date.now();

        // Fast typing speed validation (< 50ms interval)
        if (currentTime - lastKeyTime > 50) {
            barcodeBuffer = '';
        }

        lastKeyTime = currentTime;

        // Skip modifiers
        if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') {
            return;
        }

        if (e.key === 'Enter' && !e.ctrlKey && !e.altKey && !e.metaKey) {
            if (barcodeBuffer.trim().length >= 3) {
                e.preventDefault();
                const scannedCode = barcodeBuffer.trim();
                barcodeBuffer = '';
                const wasPosSearchFocused = activeEl && activeEl.id === 'pos-search-input';
                processBarcodeScan(scannedCode, wasPosSearchFocused);
            }
        } else if (e.key !== 'Enter') {
            // Standard single char keys
            if (e.key.length === 1) {
                barcodeBuffer += e.key;
            }
        }
    });
}

function processBarcodeScan(code, clearPosSearchAfter = false) {
    console.log("Barcode scanned:", code);

    // Look for product by SKU or unique barcode
    const product = state.products.find(p => (p.sku || '').trim().toUpperCase() === code.toUpperCase());

    if (product) {
        const stockSourceSelect = document.getElementById('cart-stock-source-select');
        const stockSource = stockSourceSelect ? stockSourceSelect.value : 'local';
        const currentStock = product.isCombo 
            ? window.getComboStock(product, stockSource) 
            : (stockSource === 'wholesale' ? (product.stockWholesale || 0) : product.stock);

        if (currentStock <= 0) {
            playScanSound('fail');
            alert(`El repuesto "${product.name}" no cuenta con stock disponible.`);
            if (clearPosSearchAfter) clearPOSSearch(true);
            return;
        }

        // Redirect first if needed so handleRoute renders the target view
        const needsRedirect = window.location.hash !== '#pos';
        if (needsRedirect) {
            window.location.hash = '#pos';
        }

        // Add to cart! If we redirected, handleRoute will render the page/cart, so avoid duplicate render.
        addCartItem(product.id, !needsRedirect);
        if (clearPosSearchAfter && !product.isFractional) {
            // Con talles/colores se abre el selector: limpiar sin robarle el foco
            clearPOSSearch(!productHasVariants(product));
        }
        // Flash barcode status indicator in UI
        const badge = document.getElementById('pos-barcode-badge');
        if (badge) {
            badge.style.borderColor = 'var(--primary)';
            badge.style.boxShadow = '0 0 10px rgba(var(--primary-rgb), 0.5)';
            badge.style.backgroundColor = 'var(--primary-light)';

            setTimeout(() => {
                badge.style.borderColor = '';
                badge.style.boxShadow = '';
                badge.style.backgroundColor = '';
            }, 300);
        }
        
    } else {
        // Not found
        playScanSound('warning');

        // If in inventory view, autofill barcode to New Product SKU field
        if (window.location.hash === '#inventario') {
            document.getElementById('product-modal-title').textContent = isVariantsFeatureAllowedForStore() ? "Registrar Nuevo Producto" : "Registrar Nuevo Repuesto";
            document.getElementById('product-id-field').value = "";
            document.getElementById('product-form').reset();
            document.getElementById('prod-sku').value = code;
            document.getElementById('prod-sku').readOnly = false;
            window.setVariantsEditorState(false, []);
            openModal('modal-product');
            setTimeout(() => document.getElementById('prod-name').focus(), 300);
        } else {
            alert(`Código de barras "${code}" no encontrado en el catálogo.`);
            if (clearPosSearchAfter) focusPOSSearch(true);
        }
    }
}

/* ==========================================================================
   Global Theme Handling
   ========================================================================== */
function toggleTheme() {
    const isDark = document.body.classList.contains('dark-theme');
    applyThemeMode(isDark ? 'light' : 'dark');
}

function applyThemeMode(mode) {
    const darkBtn = document.getElementById('theme-btn-dark');
    const lightBtn = document.getElementById('theme-btn-light');

    if (mode === 'dark') {
        document.body.classList.remove('light-theme');
        document.body.classList.add('dark-theme');
        darkBtn.classList.add('active');
        lightBtn.classList.remove('active');
    } else {
        document.body.classList.remove('dark-theme');
        document.body.classList.add('light-theme');
        lightBtn.classList.add('active');
        darkBtn.classList.remove('active');
    }
}

function applyAccentTheme(color) {
    // Reset all theme accent classes
    document.body.classList.remove('theme-violet', 'theme-blue', 'theme-emerald', 'theme-crimson', 'theme-amber');
    if (color && color !== 'violet') {
        document.body.classList.add(`theme-${color}`);
    }
    // Update active dot in UI
    const dots = document.querySelectorAll('#accent-pickers-container .color-dot');
    dots.forEach(d => {
        if (d.dataset.color === color) {
            d.classList.add('active');
        } else {
            d.classList.remove('active');
        }
    });
    // Re-render SVG chart to pick up color change
    if (window.location.hash === '#dashboard') {
        renderSalesChartContainer();
    }
}

/* ==========================================================================
   Modals Control
   ========================================================================== */
function selectCheckoutMethod(method) {
    const selector = document.getElementById('checkout-method-selector');
    if (!selector) return;
    const btn = selector.querySelector(`.method-btn[data-method="${method}"]`);
    if (!btn) return;

    selector.querySelectorAll('.method-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');

    if (typeof calculateCartTotals === 'function' && typeof roundSaleAmount === 'function') {
        const { total: baseTotal } = calculateCartTotals();
        const cardSurcharge = method === 'card' ? roundSaleAmount(baseTotal * 0.10) : 0;
        checkoutTotalVal = roundSaleAmount(baseTotal + cardSurcharge);

        const totalDisplayEl = document.getElementById('checkout-total-display');
        if (totalDisplayEl) {
            totalDisplayEl.textContent = `${state.settings.currency}${checkoutTotalVal.toFixed(2)}`;
        }
        const surchargeNoteEl = document.getElementById('checkout-card-surcharge-note');
        if (surchargeNoteEl) {
            if (method === 'card' && cardSurcharge > 0) {
                surchargeNoteEl.textContent = `Incluye recargo del 10% por Tarjeta (+${state.settings.currency}${cardSurcharge.toFixed(2)})`;
                surchargeNoteEl.style.display = 'block';
            } else {
                surchargeNoteEl.style.display = 'none';
            }
        }
    }

    const cashSection = document.getElementById('checkout-cash-inputs');
    const mixedSection = document.getElementById('checkout-mixed-inputs');
    const creditInfo = document.getElementById('checkout-credit-info');
    const digitalInfo = document.getElementById('checkout-digital-info');

    if (method === 'cash') {
        if (cashSection) cashSection.style.display = 'block';
        if (mixedSection) mixedSection.style.display = 'none';
        if (creditInfo) creditInfo.style.display = 'none';
        if (digitalInfo) digitalInfo.style.display = 'none';
        calculateChange();
        setTimeout(() => {
            const cashInput = document.getElementById('checkout-cash-received');
            if (cashInput) cashInput.focus();
        }, 50);
    } else if (method === 'mixed') {
        if (cashSection) cashSection.style.display = 'none';
        if (mixedSection) mixedSection.style.display = 'block';
        if (creditInfo) creditInfo.style.display = 'none';
        if (digitalInfo) digitalInfo.style.display = 'none';
        if (!document.querySelector('#checkout-mixed-rows .mixed-payment-row')) {
            initMixedPaymentRows();
        } else {
            recalculateMixedPayments();
        }
        setTimeout(() => {
            const firstInput = document.querySelector('#checkout-mixed-rows .mixed-amount-input');
            if (firstInput) firstInput.focus();
        }, 50);
    } else if (method === 'credit') {
        if (cashSection) cashSection.style.display = 'none';
        if (mixedSection) mixedSection.style.display = 'none';
        if (creditInfo) creditInfo.style.display = 'block';
        if (digitalInfo) digitalInfo.style.display = 'none';
        updateCreditCheckoutValidation();
    } else if (method === 'transfer' || method === 'mercadopago') {
        if (cashSection) cashSection.style.display = 'none';
        if (mixedSection) mixedSection.style.display = 'none';
        if (creditInfo) creditInfo.style.display = 'none';
        if (digitalInfo) {
            digitalInfo.style.display = 'block';
            const aliasEl = document.getElementById('checkout-digital-alias');
            const holderEl = document.getElementById('checkout-digital-holder');
            const titleEl = document.getElementById('checkout-digital-title');
            if (aliasEl) aliasEl.textContent = (state.settings && state.settings.storeAlias) || 'DHMOTOPARTES';
            if (holderEl) holderEl.textContent = (state.settings && state.settings.storeHolder) || 'DANIEL OSCAR HIDALGO';
            if (titleEl) {
                titleEl.innerHTML = method === 'mercadopago'
                    ? '<i data-lucide="qr-code" style="width: 16px; height: 16px; vertical-align: middle;"></i> Datos para Cobro con Mercado Pago / CVU'
                    : '<i data-lucide="arrow-left-right" style="width: 16px; height: 16px; vertical-align: middle;"></i> Datos para Transferencia Bancaria / CBU';
                if (window.lucide) lucide.createIcons();
            }
        }
        if (typeof actualizarAvisoQrMp === 'function') actualizarAvisoQrMp(method === 'mercadopago');
        document.getElementById('checkout-confirm-btn').disabled = false;
    } else {
        if (cashSection) cashSection.style.display = 'none';
        if (mixedSection) mixedSection.style.display = 'none';
        if (creditInfo) creditInfo.style.display = 'none';
        if (digitalInfo) digitalInfo.style.display = 'none';
        document.getElementById('checkout-confirm-btn').disabled = false;
    }
}

function fillExactCashAmount() {
    selectCheckoutMethod('cash');
    const cashInput = document.getElementById('checkout-cash-received');
    if (!cashInput) return;
    cashInput.value = (Math.round(checkoutTotalVal * 100) / 100).toFixed(2);
    calculateChange();
    cashInput.focus();
}

function openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
        modal.classList.add('active');
        // Handle autofocus fields
        if (modalId === 'modal-checkout') {
            const cashInput = document.getElementById('checkout-cash-received');
            cashInput.value = '';
            document.getElementById('checkout-change-display').textContent = "$0.00";

            // Auto focus cash input if method is cash
            const activeMethod = document.querySelector('#checkout-method-selector .method-btn.active');
            if (activeMethod && activeMethod.dataset.method === 'cash') {
                setTimeout(() => cashInput.focus(), 150);
            }
        }
        if (modalId === 'modal-discount') {
            setTimeout(() => {
                const discInput = document.getElementById('discount-value');
                if (discInput) {
                    discInput.focus();
                    discInput.select();
                }
            }, 150);
        }
        if (modalId === 'modal-pos-shortcuts' && window.lucide) {
            lucide.createIcons();
        }
    }
}

function closeModal(modalId, restoreFocus = true) {
    const modal = document.getElementById(modalId);
    if (modal) {
        modal.classList.remove('active');
        const posReturnModals = ['modal-checkout', 'modal-receipt', 'modal-discount', 'modal-fractional-qty', 'modal-pos-shortcuts', 'modal-variant-picker'];
        if (restoreFocus && posReturnModals.includes(modalId) && isPOSViewActive() && !getActiveModalId()) {
            focusPOSSearch(false);
        }
    }
}

/* ==========================================================================
   Date Display
   ========================================================================== */
function initDatetime() {
    const updateTime = () => {
        const now = new Date();
        const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' };
        document.getElementById('current-datetime').textContent = now.toLocaleDateString('es-ES', options);
    };
    updateTime();
    setInterval(updateTime, 60000);
}

/* ==========================================================================
   General Render Router dispatcher
   ========================================================================== */
function renderApp() {
    const hash = window.location.hash || '#dashboard';
    const targetView = hash.replace('#', '');
    
    // Only render the currently active view to save performance cycles on old PCs
    if (targetView === 'dashboard') {
        renderDashboard();
    } else if (targetView === 'pos') {
        renderPOS();
    } else if (targetView === 'inventario') {
        renderInventory();
    } else if (targetView === 'clientes') {
        renderCustomers();
    } else if (targetView === 'proveedores') {
        renderSuppliers();
    } else if (targetView === 'historial') {
        renderHistory();
    } else if (targetView === 'reportes') {
        renderReports();
    } else if (targetView === 'caja') {
        renderCaja();
    } else if (targetView === 'metricas') {
        renderMetricas();
    }
}

