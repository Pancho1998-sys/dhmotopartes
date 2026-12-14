/* ==========================================================================
   6. SETTINGS VIEW CONTROLLER
   ========================================================================== */
function saveSettings(e) {
    e.preventDefault();

    const storeName = document.getElementById('set-store-name').value.trim();
    const storeAddress = document.getElementById('set-store-address').value.trim();
    const storePhone = document.getElementById('set-store-phone').value.trim();
    const openingHoursEl = document.getElementById('set-store-hours');
    const openingHours = openingHoursEl ? openingHoursEl.value.trim() : (state.settings.openingHours || '');
    const whatsapp = document.getElementById('set-store-whatsapp').value.trim();
    const instagram = document.getElementById('set-store-instagram').value.trim();
    const brandDescription = document.getElementById('set-store-description').value.trim();
    const storeAlias = document.getElementById('set-store-alias') ? document.getElementById('set-store-alias').value.trim() : 'DHMOTOPARTES';
    const storeHolder = document.getElementById('set-store-holder') ? document.getElementById('set-store-holder').value.trim() : 'DANIEL OSCAR HIDALGO';
    const currency = document.getElementById('set-store-currency').value.trim();
    const storeTax = parseFloat(document.getElementById('set-store-tax').value) || 0;
    const geminiInputValue = document.getElementById('set-gemini-api-key') ? document.getElementById('set-gemini-api-key').value.trim() : (state.settings.geminiApiKey || '');
    // En la nube la clave se guarda en el servidor (store_secrets), no en la configuración compartida
    const geminiApiKey = isCloudStoreSession() ? '' : geminiInputValue;
    if (isCloudStoreSession() && geminiInputValue) {
        saveGeminiKeyToServer(geminiInputValue).then(ok => {
            const el = document.getElementById('set-gemini-api-key');
            if (el && ok) el.value = '';
        });
    }
    const invPinInput = document.getElementById('set-store-inventory-pin');
    const inventoryAuthPin = invPinInput ? invPinInput.value.trim() : (state.settings.inventoryAuthPin || '');

    const cardBgType = document.getElementById('set-card-bg-type').value;
    const cardBgColor = document.getElementById('set-card-bg-color').value;
    const cardBgColorHover = document.getElementById('set-card-bg-hover').value;

    const theme = document.body.classList.contains('light-theme') ? 'light' : 'dark';
    const activeDot = document.querySelector('#accent-pickers-container .color-dot.active');
    const accentColor = activeDot ? activeDot.dataset.color : 'violet';

    if (tempLogoBase64 !== null) {
        state.settings.logo = tempLogoBase64;
    }
    if (tempCardBgImageBase64 !== null) {
        state.settings.cardBgImage = tempCardBgImageBase64;
    }

    state.settings = {
        ...state.settings,
        storeName,
        storeAddress,
        storePhone,
        openingHours,
        storeAlias,
        storeHolder,
        currency,
        storeTax,
        cardBgType,
        cardBgColor,
        cardBgColorHover,
        theme,
        accentColor,
        whatsapp,
        instagram,
        brandDescription,
        geminiApiKey,
        inventoryAuthPin
    };
    // En la nube el código de autorización vive cifrado en el servidor (lo cambia el Administrador SaaS)
    if (typeof isCloudStoreSession === 'function' && isCloudStoreSession()) {
        delete state.settings.inventoryAuthPin;
    }

    // Apply brand settings dynamically
    applyBrandSettings();

    saveDatabase();
    playScanSound('success');
    alert("Configuración de la empresa y diseño visual guardados con éxito.");
}

function applyBrandSettings() {
    if (!state.settings) return;

    // Apply theme & accent
    applyThemeMode(state.settings.theme || 'dark');
    applyAccentTheme(state.settings.accentColor || 'violet');

    let storeName = state.settings.storeName || "Bigtech";
    if (currentUserRole === 'saas_admin') {
        if (activeSaasStoreSettings) {
            storeName = activeSaasStoreSettings.storeName || "Bigtech";
        } else {
            storeName = "Bigtech";
        }
    }

    // Update page title
    document.title = `${storeName} - Control de Ventas e Inventario`;

    // Sync header/sidebar text displays
    const storeNameSidebar = document.getElementById('store-name-sidebar');
    if (storeNameSidebar) {
        storeNameSidebar.textContent = storeName;
    }
    const headerStoreName = document.getElementById('header-store-name');
    if (headerStoreName) {
        headerStoreName.textContent = storeName;
    }

    if (typeof syncVariantsSectionVisibility === 'function') {
        syncVariantsSectionVisibility();
    }

    const logoTitleSidebar = document.getElementById('logo-title-sidebar');
    if (logoTitleSidebar) {
        logoTitleSidebar.innerHTML = storeName;
    }
    const logoTitleLogin = document.getElementById('logo-title-login');
    if (logoTitleLogin) {
        logoTitleLogin.innerHTML = storeName;
    }
    const catalogStoreName = document.getElementById('catalog-store-name');
    if (catalogStoreName) {
        catalogStoreName.textContent = storeName;
    }

    // Sync store settings form inputs
    const aliasInput = document.getElementById('set-store-alias');
    if (aliasInput) {
        aliasInput.value = state.settings.storeAlias || 'DHMOTOPARTES';
    }
    const holderInput = document.getElementById('set-store-holder');
    if (holderInput) {
        holderInput.value = state.settings.storeHolder || 'DANIEL OSCAR HIDALGO';
    }
    const catDisplayAlias = document.getElementById('cat-display-alias');
    if (catDisplayAlias) {
        catDisplayAlias.textContent = state.settings.storeAlias || 'DHMOTOPARTES';
    }
    const catDisplayHolder = document.getElementById('cat-display-holder');
    if (catDisplayHolder) {
        catDisplayHolder.textContent = state.settings.storeHolder || 'DANIEL OSCAR HIDALGO';
    }

    // Render description, whatsapp and instagram in public catalog
    const catalogDescText = document.getElementById('catalog-description-text');
    const catalogWhatsappLink = document.getElementById('catalog-whatsapp-link');
    const catalogInstagramLink = document.getElementById('catalog-instagram-link');
    const catalogInfoCard = document.getElementById('catalog-info-card');

    let hasInfo = false;

    if (catalogDescText) {
        const desc = state.settings.brandDescription || "";
        if (desc) {
            catalogDescText.textContent = desc;
            catalogDescText.style.display = 'block';
            hasInfo = true;
        } else {
            catalogDescText.style.display = 'none';
        }
    }

    if (catalogWhatsappLink) {
        let wa = state.settings.whatsapp || "";
        if (wa) {
            wa = wa.trim();
            let waUrl = wa;
            if (!wa.startsWith('http://') && !wa.startsWith('https://')) {
                const digits = wa.replace(/[^\d+]/g, '');
                waUrl = `https://wa.me/${digits.replace('+', '')}`;
            }
            catalogWhatsappLink.href = waUrl;
            catalogWhatsappLink.style.display = 'inline-flex';
            hasInfo = true;
        } else {
            catalogWhatsappLink.style.display = 'none';
        }
    }

    if (catalogInstagramLink) {
        let ig = state.settings.instagram || "";
        if (ig) {
            ig = ig.trim();
            let igUrl = ig;
            if (!ig.startsWith('http://') && !ig.startsWith('https://')) {
                const username = ig.replace('@', '');
                igUrl = `https://instagram.com/${username}`;
            }
            catalogInstagramLink.href = igUrl;
            catalogInstagramLink.style.display = 'inline-flex';
            hasInfo = true;
        } else {
            catalogInstagramLink.style.display = 'none';
        }
    }

    if (catalogInfoCard) {
        catalogInfoCard.style.display = hasInfo ? 'flex' : 'none';
    }

    if (window.lucide && hasInfo) {
        lucide.createIcons();
    }

    // Logo handling
    const logoUrl = (currentUserRole === 'saas_admin' && activeSaasStoreSettings) ? (activeSaasStoreSettings.logo || "") : state.settings.logo;
    const sidebarLogoIcon = document.getElementById('logo-icon-container');
    const sidebarLogoDefault = document.getElementById('logo-icon-default');
    const sidebarLogoImg = document.getElementById('logo-icon-img');

    const loginLogoIcon = document.getElementById('login-logo-container');
    const loginLogoDefault = document.getElementById('login-logo-default');
    const loginLogoImg = document.getElementById('login-logo-img');

    const catalogLogoIcon = document.getElementById('catalog-logo-container');
    const catalogLogoDefault = document.getElementById('catalog-logo-default');
    const catalogLogoImg = document.getElementById('catalog-logo-img');

    const headerLogoDefault = document.getElementById('header-store-icon-default');
    const headerLogoImg = document.getElementById('header-store-logo-img');

    if (logoUrl) {
        // Display custom logo image
        if (sidebarLogoIcon) sidebarLogoIcon.classList.add('has-custom-logo');
        if (sidebarLogoDefault) sidebarLogoDefault.style.display = 'none';
        if (sidebarLogoImg) {
            sidebarLogoImg.src = logoUrl;
            sidebarLogoImg.style.display = 'block';
        }

        if (loginLogoIcon) loginLogoIcon.classList.add('has-custom-logo');
        if (loginLogoDefault) loginLogoDefault.style.display = 'none';
        if (loginLogoImg) {
            loginLogoImg.src = logoUrl;
            loginLogoImg.style.display = 'block';
        }

        if (catalogLogoIcon) catalogLogoIcon.classList.add('has-custom-logo');
        if (catalogLogoDefault) catalogLogoDefault.style.display = 'none';
        if (catalogLogoImg) {
            catalogLogoImg.src = logoUrl;
            catalogLogoImg.style.display = 'block';
        }

        if (headerLogoDefault) headerLogoDefault.style.display = 'none';
        if (headerLogoImg) {
            headerLogoImg.src = logoUrl;
            headerLogoImg.style.display = 'block';
        }
    } else {
        // Default wrench icon
        if (sidebarLogoIcon) sidebarLogoIcon.classList.remove('has-custom-logo');
        if (sidebarLogoDefault) sidebarLogoDefault.style.display = 'block';
        if (sidebarLogoImg) sidebarLogoImg.style.display = 'none';

        if (loginLogoIcon) loginLogoIcon.classList.remove('has-custom-logo');
        if (loginLogoDefault) loginLogoDefault.style.display = 'block';
        if (loginLogoImg) loginLogoImg.style.display = 'none';

        if (catalogLogoIcon) catalogLogoIcon.classList.remove('has-custom-logo');
        if (catalogLogoDefault) catalogLogoDefault.style.display = 'block';
        if (catalogLogoImg) catalogLogoImg.style.display = 'none';

        if (headerLogoDefault) headerLogoDefault.style.display = 'block';
        if (headerLogoImg) headerLogoImg.style.display = 'none';
    }

    // Card custom styles logic
    const bgType = state.settings.cardBgType || 'default';
    const bgColor = state.settings.cardBgColor || '#1f2937';
    const bgHover = state.settings.cardBgColorHover || '#26354a';
    const bgImage = state.settings.cardBgImage || '';

    let dynamicCss = '';

    if (bgType === 'glass') {
        dynamicCss = `
            :root {
                --bg-card: rgba(30, 41, 59, 0.75) !important;
                --bg-card-hover: rgba(30, 41, 59, 0.85) !important;
                --border-color: rgba(255, 255, 255, 0.08) !important;
            }
            body.light-theme {
                --bg-card: rgba(255, 255, 255, 0.8) !important;
                --bg-card-hover: rgba(255, 255, 255, 0.9) !important;
                --border-color: rgba(15, 23, 42, 0.08) !important;
            }
            .metric-card, .dashboard-panel, .prod-card, .data-table-card, .data-op-card, .login-card {
                backdrop-filter: blur(14px) !important;
                -webkit-backdrop-filter: blur(14px) !important;
                box-shadow: 0 4px 15px rgba(0, 0, 0, 0.05) !important;
            }
        `;
    } else if (bgType === 'aurora') {
        dynamicCss = `
            :root {
                --bg-card: linear-gradient(135deg, rgba(30, 41, 59, 0.95) 0%, rgba(249, 115, 22, 0.06) 100%) !important;
                --bg-card-hover: linear-gradient(135deg, rgba(38, 53, 74, 0.95) 0%, rgba(249, 115, 22, 0.1) 100%) !important;
                --border-color: rgba(249, 115, 22, 0.25) !important;
                --border-hover: rgba(249, 115, 22, 0.45) !important;
            }
            body.light-theme {
                --bg-card: linear-gradient(135deg, #ffffff 0%, rgba(249, 115, 22, 0.04) 100%) !important;
                --bg-card-hover: linear-gradient(135deg, #f8fafc 0%, rgba(249, 115, 22, 0.08) 100%) !important;
                --border-color: rgba(249, 115, 22, 0.18) !important;
                --border-hover: rgba(249, 115, 22, 0.35) !important;
            }
            .metric-card, .dashboard-panel, .prod-card, .data-table-card, .data-op-card, .login-card {
                box-shadow: 0 4px 15px rgba(0, 0, 0, 0.05) !important;
            }
        `;
    } else if (bgType === 'carbon') {
        dynamicCss = `
            :root {
                --bg-card: linear-gradient(135deg, #1e293b 0%, #0f172a 100%) !important;
                --bg-card-hover: linear-gradient(135deg, #273549 0%, #162030 100%) !important;
                --border-color: rgba(255, 255, 255, 0.05) !important;
                --border-hover: rgba(255, 255, 255, 0.1) !important;
            }
            body.light-theme {
                --bg-card: linear-gradient(135deg, #ffffff 0%, #f1f5f9 100%) !important;
                --bg-card-hover: linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%) !important;
                --border-color: #cbd5e1 !important;
                --border-hover: #94a3b8 !important;
            }
            .metric-card, .dashboard-panel, .prod-card, .data-table-card, .data-op-card, .login-card {
                box-shadow: 0 4px 15px rgba(0, 0, 0, 0.05) !important;
            }
        `;
    } else if (bgType === 'color') {
        dynamicCss = `
            :root {
                --bg-card: ${bgColor} !important;
                --bg-card-hover: ${bgHover} !important;
            }
        `;
    } else if (bgType === 'image') {
        if (bgImage) {
            dynamicCss = `
                .metric-card, .dashboard-panel, .prod-card, .data-table-card, .data-op-card, .login-card {
                    background-image: url('${bgImage}') !important;
                    background-size: cover !important;
                    background-position: center !important;
                    background-repeat: no-repeat !important;
                    border-color: rgba(255, 255, 255, 0.08) !important;
                }
            `;
        }
    }

    const styleTag = document.getElementById('custom-brand-styles');
    if (styleTag) {
        styleTag.innerHTML = dynamicCss;
    }
}

// Category Management Functions
function renderCategorySettings() {
    const list = document.getElementById('settings-category-list');
    if (!list) return;

    if (!state.settings.categories) {
        state.settings.categories = ['Sistema Eléctrico', 'Repuestos de Motor', 'Frenos', 'Transmisión', 'Herramientas', 'Accesorios', 'Aceites'];
    }

    let html = '';
    state.settings.categories.forEach((cat, index) => {
        html += `
            <div class="category-item">
                <span>${cat}</span>
                <button class="btn-icon" onclick="deleteCategory(${index})" title="Eliminar categoría" style="color: var(--rose-red);">
                    <i data-lucide="trash-2" style="width: 16px; height: 16px;"></i>
                </button>
            </div>
        `;
    });
    list.innerHTML = html;
    if (window.lucide) lucide.createIcons();
}

window.addCategory = function () {
    const input = document.getElementById('new-category-name');
    const name = input.value.trim();
    if (!name) return;

    if (!state.settings.categories) state.settings.categories = [];
    if (state.settings.categories.includes(name)) {
        alert("La categoría ya existe.");
        return;
    }

    state.settings.categories.push(name);
    input.value = '';
    saveDatabase();
    renderCategorySettings();
    renderInventory();

    // Also re-render POS tabs if we are in POS view
    if (document.getElementById('view-pos').classList.contains('active')) {
        renderPOS();
    }
}

window.deleteCategory = function (index) {
    if (!state.settings.categories) return;

    const catName = state.settings.categories[index];
    const inUse = state.products.some(p => p.category === catName);

    if (inUse) {
        const confirmDelete = confirm(`Hay productos utilizando la categoría "${catName}". ¿Estás seguro de eliminarla? Los productos conservarán el nombre de la categoría pero ya no aparecerá en el menú principal.`);
        if (!confirmDelete) return;
    }

    state.settings.categories.splice(index, 1);
    saveDatabase();
    renderCategorySettings();
    renderInventory();

    if (document.getElementById('view-pos').classList.contains('active')) {
        renderPOS();
    }
}

/* ==========================================================================
   Public Customer Catalog Controller
   ========================================================================== */
function renderCatalog() {
    const storeName = state.settings.storeName || "Bigtech";
    const logoUrl = state.settings.logo;

    // Sync store name and logo preview elements
    const catalogStoreName = document.getElementById('catalog-store-name');
    if (catalogStoreName) catalogStoreName.textContent = storeName;

    const catalogLogoDefault = document.getElementById('catalog-logo-default');
    const catalogLogoImg = document.getElementById('catalog-logo-img');
    const catalogLogoIcon = document.getElementById('catalog-logo-container');
    if (logoUrl) {
        if (catalogLogoIcon) catalogLogoIcon.classList.add('has-custom-logo');
        if (catalogLogoDefault) catalogLogoDefault.style.display = 'none';
        if (catalogLogoImg) {
            catalogLogoImg.src = logoUrl;
            catalogLogoImg.style.display = 'block';
        }
    } else {
        if (catalogLogoIcon) catalogLogoIcon.classList.remove('has-custom-logo');
        if (catalogLogoDefault) catalogLogoDefault.style.display = 'block';
        if (catalogLogoImg) catalogLogoImg.style.display = 'none';
    }

    // Populate Category Tabs
    const tabsContainer = document.getElementById('catalog-categories-container');
    if (tabsContainer) {
        const categories = ['Todas', ...(state.settings.categories || [])];
        let tabsHtml = '';
        categories.forEach(cat => {
            const displayCat = cat === 'Todas' ? '' : cat;
            const activeClass = activeCatalogCategory === displayCat ? 'active' : '';
            tabsHtml += `
                <button class="category-tab ${activeClass}" onclick="setCatalogCategory('${displayCat}')">
                    ${cat}
                </button>
            `;
        });
        tabsContainer.innerHTML = tabsHtml;
    }

    renderCatalogProductGrid();
}

window.setCatalogCategory = function (cat) {
    activeCatalogCategory = cat;
    renderCatalog();
};

function renderCatalogProductGrid() {
    const searchVal = document.getElementById('catalog-search-input').value;
    const grid = document.getElementById('catalog-products-grid');
    if (!grid) return;

    const filtered = filterAndRankProducts(state.products, searchVal, {
        category: activeCatalogCategory,
        stockSource: 'local',
        extraFilter: p => !p.isFractional
    });

    if (filtered.length === 0) {
        grid.innerHTML = `
            <div class="empty-state-small" style="grid-column: 1 / -1;">
                <i data-lucide="package-x" style="width: 48px; height: 48px; opacity: 0.3;"></i>
                <p>No se encontraron repuestos o herramientas en este catálogo.</p>
            </div>
        `;
    } else {
        let cardsHtml = '';
        filtered.forEach(p => {
            cardsHtml += createCatalogProductCard(p, state.settings.currency);
        });
        grid.innerHTML = cardsHtml;
    }

    if (window.lucide) lucide.createIcons();
}

// Export database as JSON file download
function exportJSONBackup() {
    const dateStr = typeof getLocalDateStr === 'function' ? getLocalDateStr() : new Date().toISOString().slice(0, 10);
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute("href", blobUrl);
    downloadAnchor.setAttribute("download", `dhmotopartes_backup_${dateStr}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    playScanSound('success');
}

// Restore database from JSON backup upload
function importJSONBackup(e) {
    const fileReader = new FileReader();
    fileReader.onload = async function (event) {
        try {
            const parsedData = JSON.parse(event.target.result);

            // Validate schema
            if (parsedData.products && parsedData.sales && parsedData.customers && parsedData.settings) {
                await runDailyAutoBackup('pre_import', true);
                const prevVersion = state && state.version ? state.version : 0;
                state = ensureStateProperties(parsedData);
                if (prevVersion > (state.version || 0)) {
                    state.version = prevVersion;
                }
                await saveDatabase();
                syncSettingsInputs(); // sync settings inputs
                renderApp();
                playScanSound('success');
                alert("Base de datos restaurada con éxito.");
            } else {
                throw new Error("El archivo no contiene el formato correcto de DHMotopartes.");
            }
        } catch (error) {
            playScanSound('fail');
            alert(`Error al importar el archivo: ${error.message}`);
        }
    };
    if (e.target.files[0]) {
        fileReader.readAsText(e.target.files[0]);
    }
}

// Export sales logs as a CSV file
function exportSalesCSV() {
    if (state.sales.length === 0) {
        alert("No se registran ventas para exportar.");
        return;
    }

    // CSV Headers
    let csvContent = "data:text/csv;charset=utf-8,";
    const showNegocio = (currentUserRole === 'saas_admin' || currentUserRole === 'superadmin');
    if (showNegocio) {
        csvContent += "Folio,Fecha,Negocio,Cliente,Subtotal,Descuento,Impuestos,Total,Metodo Pago,Estado\r\n";
    } else {
        csvContent += "Folio,Fecha,Cliente,Subtotal,Descuento,Impuestos,Total,Metodo Pago,Estado\r\n";
    }

    state.sales.forEach(s => {
        const row = [
            s.id,
            new Date(s.date).toISOString().replace('T', ' ').slice(0, 19)
        ];
        if (showNegocio) {
            row.push(`"${s.storeName || (state.settings && state.settings.storeName) || 'Bigtech'}"`);
        }
        const pmExport = (s.paymentMethod === 'mixed' && typeof getSalePaymentLabel === 'function')
            ? `"${getSalePaymentLabel(s, false, (state.settings && state.settings.currency) || '$')}"`
            : s.paymentMethod;
        row.push(
            `"${s.customerName}"`,
            s.subtotal.toFixed(2),
            s.discount.toFixed(2),
            s.tax.toFixed(2),
            s.total.toFixed(2),
            pmExport,
            s.status
        );
        csvContent += row.join(",") + "\r\n";
    });

    const encodedUri = encodeURI(csvContent);
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute("href", encodedUri);
    downloadAnchor.setAttribute("download", `reporte_ventas_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    playScanSound('success');
}

