/* ==========================================================================
   Initialization & Authentication
   ========================================================================== */
document.addEventListener('DOMContentLoaded', async () => {
    initFacturador();
    await setupAuthentication();
    initRouter();
    initDatetime();
    setupEventListeners();
    setupBarcodeListener();
    initAutoBackupSystem();
    // setupCajeroRegistration();

    // Listen for custom hash changes
    window.addEventListener('hashchange', handleRoute);

    // Listen for recovery of internet connection
    window.addEventListener('online', async () => {
        console.log("Internet connection restored. Attempting to sync offline data...");
        if (myStoreId && localStorage.getItem('dhmotopartes_needs_sync_' + myStoreId) === 'true' && !isSyncing) {
            await saveDatabase();
        }
    });

    // Check periodically (every 30 seconds) if sync is needed and we are online
    setInterval(async () => {
        if (myStoreId && localStorage.getItem('dhmotopartes_needs_sync_' + myStoreId) === 'true' && !isSyncing) {
            const session = supabaseClient ? (await supabaseClient.auth.getSession()).data.session : null;
            if (supabaseInitialized && session && session.user) {
                console.log("Periodic sync check: Unsynced changes detected. Attempting sync...");
                await saveDatabase();
            }
        }
    }, 30000);
});

// Update connection status label on sidebar
function updateSidebarStatus(status, text) {
    const dot = document.getElementById('store-status-dot');
    const label = document.getElementById('store-status-text');
    if (dot) {
        if (status === 'online') {
            dot.className = "status-dot online pulse";
        } else if (status === 'pending') {
            dot.className = "status-dot pending pulse";
        } else {
            dot.className = "status-dot offline";
        }
    }
    if (label) {
        label.textContent = text;
    }
}

function setupSupabaseRealtime() {
    if (supabaseSyncActive || !myStoreId || !supabaseInitialized) return;
    
    supabaseClient.channel('public:store_states')
        .on(
            'postgres_changes',
            { event: 'UPDATE', schema: 'public', table: 'store_states', filter: `store_id=eq.${myStoreId}` },
            (payload) => {
                console.log("Realtime state update received from Supabase");
                if (localStorage.getItem('dhmotopartes_needs_sync_' + myStoreId) !== 'true') {
                    if (payload.new && payload.new.state) {
                        state = ensureStateProperties(payload.new.state);
                        setSyncBase(state);
                        syncSettingsInputs();
                        renderApp();
                    }
                } else {
                    console.log("Realtime update ignored: local changes are pending sync.");
                }
            }
        )
        .subscribe();

    supabaseSyncActive = true;
}

let currentUserRole = 'usuario';
let currentUserProfile = null;
let myStoreId = null;
let isExecutable = false;
let isLocalOfflineMode = false;

function isNetworkOfflineError(error) {
    if (!window.navigator.onLine) return true;
    if (!error) return false;
    const msg = String(error.message || error).toLowerCase();
    return msg.includes('failed to fetch') ||
        msg.includes('networkerror') ||
        msg.includes('fetch') ||
        msg.includes('enotfound') ||
        msg.includes('internet') ||
        error.code === 'PGRST102' ||
        error.status === 0;
}

// Perfil del usuario + funciones activadas de su tienda (stores.features).
// Si la columna features todavía no existe (SQL 07 sin ejecutar), usa la consulta anterior.
async function fetchUserProfileWithFeatures(userId) {
    const res = await supabaseClient
        .from('user_profiles')
        .select('first_name, last_name, dni, role, store_id, stores (name, features)')
        .eq('id', userId)
        .single();
    if (res.error && /features/i.test(String(res.error.message || '') + String(res.error.details || ''))) {
        return supabaseClient
            .from('user_profiles')
            .select('first_name, last_name, dni, role, store_id, stores (name)')
            .eq('id', userId)
            .single();
    }
    return res;
}

// Setup Supabase Auth & Login UI flow
async function setupAuthentication() {
    const loginOverlay = document.getElementById('login-overlay');
    const loginForm = document.getElementById('login-form');
    const loginEmail = document.getElementById('login-email');
    const loginPassword = document.getElementById('login-password');
    const loginError = document.getElementById('login-error-message');
    const loginStatus = document.getElementById('login-status-notice');
    const loginBtnLocal = document.getElementById('login-btn-local');
    const btnLogout = document.getElementById('btn-logout');

    if (loginBtnLocal) {
        loginBtnLocal.onclick = () => {
            // Hide standard login form, show local role selection
            const loginForm = document.getElementById('login-form');
            const localLoginSection = document.getElementById('local-login-section');
            if (loginForm && localLoginSection) {
                loginForm.style.display = 'none';
                localLoginSection.style.display = 'block';
            }
        };
    }

    const localLoginConfirmBtn = document.getElementById('local-login-confirm-btn');
    if (localLoginConfirmBtn) {
        localLoginConfirmBtn.onclick = async () => {
            const roleSelect = document.getElementById('local-role-select');
            currentUserRole = roleSelect ? roleSelect.value : 'superadmin';
            isLocalOfflineMode = true;
            
            // Set dummy user profile locally
            currentUserProfile = {
                first_name: currentUserRole === 'cajero' ? "Cajero" : "Usuario",
                last_name: "Local",
                dni: "",
                role: currentUserRole,
                store_id: null
            };
            myStoreId = null;

            const avatarEl = document.getElementById('user-avatar');
            const nameEl = document.getElementById('user-name-display');
            if (avatarEl) avatarEl.textContent = currentUserRole === 'cajero' ? 'CL' : 'UL';
            if (nameEl) nameEl.textContent = `${currentUserProfile.first_name} Local`;
            if (btnLogout) btnLogout.style.display = 'inline-flex';

            if (loginOverlay) {
                loginOverlay.classList.remove('active');
                loginOverlay.style.display = 'none';
            }

            // Show/hide navigation tabs
            const allNavIds = ['nav-dashboard', 'nav-pos', 'nav-inventario', 'nav-clientes', 'nav-proveedores', 'nav-historial', 'nav-reportes', 'nav-caja', 'nav-metricas', 'nav-configuracion'];
            allNavIds.forEach(id => {
                const el = document.getElementById(id);
                if (el && el.parentElement) el.parentElement.style.display = 'block';
            });

            const navSaas = document.getElementById('nav-item-saas');
            if (navSaas) navSaas.style.display = 'none';

            const cajerosPanel = document.getElementById('superadmin-cajeros-panel');
            if (cajerosPanel) cajerosPanel.style.display = 'none';

            if (currentUserRole === 'cajero') {
                const navItemsToHide = ['nav-dashboard', 'nav-inventario', 'nav-clientes', 'nav-proveedores', 'nav-historial', 'nav-reportes', 'nav-caja', 'nav-metricas', 'nav-configuracion'];
                navItemsToHide.forEach(id => {
                    const el = document.getElementById(id);
                    if (el && el.parentElement) el.parentElement.style.display = 'none';
                });
                if (window.location.hash === '#dashboard' || window.location.hash === '') {
                    window.location.hash = '#pos';
                }
            } else {
                if (window.location.hash === '' || window.location.hash === '#pos') {
                    window.location.hash = '#dashboard';
                }
            }

            await loadDatabase();
            renderApp();
        };
    }

    const localLoginBackBtn = document.getElementById('local-login-back-btn');
    if (localLoginBackBtn) {
        localLoginBackBtn.onclick = () => {
            const loginForm = document.getElementById('login-form');
            const localLoginSection = document.getElementById('local-login-section');
            if (loginForm && localLoginSection) {
                loginForm.style.display = 'block';
                localLoginSection.style.display = 'none';
            }
        };
    }

    // Detectar si estamos en el ejecutable compilado (.exe)
    try {
        if (window.location.protocol !== 'file:') {
            const res = await fetch('/api/info');
            if (res.ok) {
                const data = await res.json();
                isExecutable = !!data.frozen;
            }
        }
    } catch (e) {
        console.warn("No se pudo conectar al servidor de control de entorno. Asumiendo desarrollo.", e);
    }

    // Set up logout button click listener
    if (btnLogout) {
        btnLogout.addEventListener('click', async () => {
            const wasLocalOffline = isLocalOfflineMode;
            isLocalOfflineMode = false;
            currentUserRole = 'usuario';
            currentUserProfile = null;
            myStoreId = null;
            resetStateToDefault();

            const hasCloudSession = !wasLocalOffline && supabaseInitialized && supabaseClient
                ? !!(await supabaseClient.auth.getSession()).data.session
                : false;

            if (hasCloudSession) {
                await supabaseClient.auth.signOut();
                playScanSound('warning');
            } else {
                renderApp();
                const localLoginSection = document.getElementById('local-login-section');
                if (loginForm) loginForm.style.display = 'block';
                if (localLoginSection) localLoginSection.style.display = 'none';
                if (loginOverlay) {
                    loginOverlay.classList.add('active');
                    loginOverlay.style.display = 'flex';
                }
                btnLogout.style.display = 'none';
                playScanSound('warning');
            }
        });
    }

    if (!supabaseInitialized) {
        // Supabase is not available or not configured; allow local offline mode seamlessly.
        if (loginOverlay) {
            loginOverlay.classList.add('active');
            loginOverlay.style.display = 'flex';
        }
        
        if (loginStatus) {
            loginStatus.innerHTML = isExecutable
                ? `ℹ️ <strong>Sin conexión a la nube.</strong><br>Podés usar el botón de <strong>Modo Local</strong> para trabajar sin internet.`
                : `⚠️ <strong>Base de datos en la nube no disponible.</strong><br>Podés usar el <strong>Modo Local</strong> o verificar <code>supabase-config.js</code>.`;
        }
        if (loginBtnLocal) {
            loginBtnLocal.style.display = 'block';
        }
        // Disable cloud submit button since Supabase is unavailable
        const btnSubmit = document.getElementById('login-btn-submit');
        if (btnSubmit) btnSubmit.disabled = true;
        return;
    }

    // Supabase is configured!
    if (loginOverlay) {
        loginOverlay.classList.add('active');
        loginOverlay.style.display = 'flex';
    }
    if (loginStatus) {
        loginStatus.textContent = "Ingresa tus credenciales para acceder a la base de datos remota.";
    }

    // Mostrar siempre el botón de modo local para permitir trabajo sin conexión
    if (loginBtnLocal) {
        loginBtnLocal.style.display = 'block';
    }

    supabaseClient.auth.onAuthStateChange(async (event, session) => {
        if (session && session.user) {
            isLocalOfflineMode = false;
            const user = session.user;
            console.log("Usuario autenticado en Supabase:", user.email);
            try {
                // Fetch profile and check role
                let { data: profile, error } = await fetchUserProfileWithFeatures(user.id);
 
                if (error || !profile) {
                    console.error("Error al obtener perfil, verificando respaldo local...", error);
                    if (isNetworkOfflineError(error)) {
                        const cached = localStorage.getItem('dhmotopartes_cached_profile');
                        if (cached) {
                            try {
                                profile = JSON.parse(cached);
                                console.log("Modo offline: Usando perfil de usuario cacheado.");
                            } catch (e) {
                                console.error("Error parsing cached profile:", e);
                            }
                        }
                    }
                    
                    if (!profile) {
                        await new Promise(r => setTimeout(r, 800));
                        const { data: retryProfile } = await fetchUserProfileWithFeatures(user.id);
                        if (!retryProfile) {
                            // Check cache one more time
                            const cached = localStorage.getItem('dhmotopartes_cached_profile');
                            if (cached) {
                                try {
                                    profile = JSON.parse(cached);
                                    console.log("Modo offline (reintento): Usando perfil de usuario cacheado.");
                                } catch (e) {
                                    console.error("Error parsing cached profile:", e);
                                }
                            }
                            
                            if (!profile) {
                                alert("Error al cargar perfil de usuario en la base de datos.");
                                await supabaseClient.auth.signOut();
                                return;
                            }
                        } else {
                            profile = retryProfile;
                        }
                    }
                }

                // Cache profile if successfully retrieved or read
                if (profile) {
                    localStorage.setItem('dhmotopartes_cached_profile', JSON.stringify(profile));
                }

                // Authorize
                if (profile.role !== 'admin' && profile.role !== 'superadmin' && profile.role !== 'saas_admin' && profile.role !== 'cajero') {
                    alert("Acceso denegado: Este panel es exclusivo para Cajeros, Administradores, Superadministradores o SaaS Admin.");
                    await supabaseClient.auth.signOut();
                    return;
                }

                if (profile.role !== 'saas_admin' && !profile.store_id) {
                    alert("Error: Tu cuenta no está vinculada a ninguna tienda (store_id nulo). Contacta al administrador.");
                    await supabaseClient.auth.signOut();
                    return;
                }

                currentUserRole = profile.role;
                currentUserProfile = profile;
                myStoreId = profile.store_id;

                const initials = ((profile.first_name || '')[0] || '') + ((profile.last_name || '')[0] || '');
                const emailInitials = initials.toUpperCase() || user.email.slice(0, 2).toUpperCase();

                const avatarEl = document.getElementById('user-avatar');
                const nameEl = document.getElementById('user-name-display');

                if (avatarEl) avatarEl.textContent = emailInitials;
                if (nameEl) nameEl.textContent = `${profile.first_name || ''} ${profile.last_name || ''}`.trim() || user.email.split('@')[0];
                if (btnLogout) btnLogout.style.display = 'inline-flex';

                if (loginOverlay) {
                    loginOverlay.classList.remove('active');
                    loginOverlay.style.display = 'none';
                }

                // Reset all navigation display to block first
                const allNavIds = ['nav-dashboard', 'nav-pos', 'nav-inventario', 'nav-clientes', 'nav-proveedores', 'nav-historial', 'nav-reportes', 'nav-caja', 'nav-configuracion'];
                allNavIds.forEach(id => {
                    const el = document.getElementById(id);
                    if (el && el.parentElement) el.parentElement.style.display = 'block';
                });

                // Show/Hide panels based on role
                if (currentUserRole === 'cajero') {
                    // En la nube el cajero ve el Inventario (los cambios piden el código del administrador)
                    const navItemsToHide = ['nav-dashboard', 'nav-clientes', 'nav-proveedores', 'nav-historial', 'nav-reportes', 'nav-caja', 'nav-metricas', 'nav-configuracion'];
                    navItemsToHide.forEach(id => {
                        const el = document.getElementById(id);
                        if (el && el.parentElement) el.parentElement.style.display = 'none';
                    });
                    if (window.location.hash === '#dashboard' || window.location.hash === '') {
                        window.location.hash = '#pos';
                    }
                } else if (currentUserRole === 'saas_admin') {
                    const navItemsToHide = ['nav-pos', 'nav-inventario', 'nav-clientes', 'nav-proveedores', 'nav-caja', 'nav-reportes', 'nav-metricas', 'nav-configuracion'];
                    navItemsToHide.forEach(id => {
                        const el = document.getElementById(id);
                        if (el && el.parentElement) el.parentElement.style.display = 'none';
                    });
                    const targetView = window.location.hash.replace('#', '');
                    const forbiddenViewsForSaaSAdmin = ['pos', 'inventario', 'clientes', 'proveedores', 'caja', 'reportes', 'metricas', 'configuracion'];
                    if (window.location.hash === '' || forbiddenViewsForSaaSAdmin.includes(targetView)) {
                        window.location.hash = '#dashboard';
                    }
                }

                // Show/Hide SaaS panel link if global admin
                const navSaas = document.getElementById('nav-item-saas');
                if (navSaas) {
                    if (currentUserRole === 'saas_admin') {
                        navSaas.style.display = 'block';
                        loadSaasStores();
                    } else {
                        navSaas.style.display = 'none';
                    }
                }

                // Show/Hide cashier management if superadmin
                const cajerosPanel = document.getElementById('superadmin-cajeros-panel');
                if (cajerosPanel) {
                    if (currentUserRole === 'superadmin') {
                        cajerosPanel.style.display = 'block';
                        renderCajerosList();
                    } else {
                        cajerosPanel.style.display = 'none';
                    }
                }

                // Load DB from Supabase (Skip loading store DB if saas_admin)
                if (currentUserRole !== 'saas_admin') {
                    await loadDatabase();
                } else {
                    applyBrandSettings();
                }


            } catch (err) {
                console.error("Auth state processing failed:", err);
            }
        } else {
            console.log("Usuario desautenticado.");
            currentUserRole = 'usuario';
            currentUserProfile = null;
            myStoreId = null;
            resetStateToDefault();
            renderApp();

            if (loginOverlay) {
                loginOverlay.classList.add('active');
                loginOverlay.style.display = 'flex';
            }
            if (btnLogout) btnLogout.style.display = 'none';

            // Clean active sync state if logging out
            supabaseSyncActive = false;
            // Clear realtime channel
            try {
                supabaseClient.channel('public:store_states').unsubscribe();
            } catch (e) { }
        }
    });

    // Handle login form submit
    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const email = loginEmail.value.trim();
            const password = loginPassword.value;

            if (loginError) loginError.style.display = 'none';
            const btnSubmit = document.getElementById('login-btn-submit');
            if (btnSubmit) {
                btnSubmit.disabled = true;
                btnSubmit.innerHTML = `<i data-lucide="loader" class="animate-spin" style="animation: spin 1s linear infinite;"></i> Cargando...`;
                if (window.lucide) lucide.createIcons();
            }

            try {
                const { data, error } = await supabaseClient.auth.signInWithPassword({
                    email,
                    password
                });

                if (error) throw error;
                playScanSound('success');
            } catch (error) {
                console.error("Error al iniciar sesión:", error);
                playScanSound('fail');
                if (loginError) {
                    loginError.style.display = 'block';
                    loginError.textContent = "Error: " + getFriendlyAuthErrorMessage(error);
                }
            } finally {
                if (btnSubmit) {
                    btnSubmit.disabled = false;
                    btnSubmit.innerHTML = `<i data-lucide="log-in"></i> Acceder al Sistema`;
                    if (window.lucide) lucide.createIcons();
                }
            }
        });
    }
}

function getFriendlyAuthErrorMessage(error) {
    if (!error) return 'Error desconocido.';
    const message = error.message.toLowerCase();
    if (message.includes('failed to fetch') || message.includes('networkerror') || message.includes('enotfound')) {
        return 'No se pudo conectar con la base de datos en la nube (el proyecto de Supabase puede estar pausado o sin internet). Haz clic en el botón "Trabajar sin Conexión (Modo Local)" que ves debajo para ingresar.';
    }
    if (message.includes('invalid login credentials') || message.includes('invalid credentials')) {
        return 'Correo o contraseña incorrectos.';
    }
    if (message.includes('email not confirmed')) {
        return 'El correo electrónico no ha sido verificado.';
    }
    return error.message;
}

// Sync settings inputs with state settings
function syncSettingsInputs() {
    if (state.settings) {
        const nameEl = document.getElementById('set-store-name');
        const addrEl = document.getElementById('set-store-address');
        const phoneEl = document.getElementById('set-store-phone');
        const whatsappEl = document.getElementById('set-store-whatsapp');
        const instagramEl = document.getElementById('set-store-instagram');
        const descEl = document.getElementById('set-store-description');
        const currEl = document.getElementById('set-store-currency');
        const taxEl = document.getElementById('set-store-tax');

        if (nameEl) nameEl.value = state.settings.storeName || "";
        if (addrEl) addrEl.value = state.settings.storeAddress || "";
        if (phoneEl) phoneEl.value = state.settings.storePhone || "";
        const hoursEl = document.getElementById('set-store-hours');
        if (hoursEl) hoursEl.value = state.settings.openingHours || "";
        if (whatsappEl) whatsappEl.value = state.settings.whatsapp || "";
        if (instagramEl) instagramEl.value = state.settings.instagram || "";
        if (descEl) descEl.value = state.settings.brandDescription || "";
        if (currEl) currEl.value = state.settings.currency || "";
        if (taxEl) taxEl.value = state.settings.storeTax || 0;
        const geminiKeyEl = document.getElementById('set-gemini-api-key');
        if (geminiKeyEl) {
            // En la nube la clave vive en el servidor: nunca se muestra ni se guarda en la configuración
            geminiKeyEl.value = isCloudStoreSession() ? '' : (state.settings.geminiApiKey || '');
            if (isCloudStoreSession()) refreshGeminiKeyStatus();
        }
        const invPinEl = document.getElementById('set-store-inventory-pin');
        if (invPinEl) invPinEl.value = state.settings.inventoryAuthPin || "";

        // Brand & Design Sync
        const cardBgType = state.settings.cardBgType || "default";
        const cardBgColor = state.settings.cardBgColor || "#1f2937";
        const cardBgColorHover = state.settings.cardBgColorHover || "#26354a";
        const logo = state.settings.logo || "";
        const cardBgImage = state.settings.cardBgImage || "";

        tempLogoBase64 = logo;
        tempCardBgImageBase64 = cardBgImage;

        const cardBgTypeSelect = document.getElementById('set-card-bg-type');
        const cardBgColorInput = document.getElementById('set-card-bg-color');
        const cardBgColorHoverInput = document.getElementById('set-card-bg-hover');

        if (cardBgTypeSelect) cardBgTypeSelect.value = cardBgType;
        if (cardBgColorInput) cardBgColorInput.value = cardBgColor;
        if (cardBgColorHoverInput) cardBgColorHoverInput.value = cardBgColorHover;

        // Toggle groups visibility
        const colorGroup = document.getElementById('card-bg-color-group');
        const imageGroup = document.getElementById('card-bg-image-group');
        if (colorGroup) colorGroup.style.display = (cardBgType === 'color') ? 'block' : 'none';
        if (imageGroup) imageGroup.style.display = (cardBgType === 'image') ? 'block' : 'none';

        // Logo uploader UI sync
        const logoDropzone = document.getElementById('brand-logo-dropzone');
        const logoPreviewContainer = document.getElementById('brand-logo-preview-container');
        const logoPreviewImg = document.getElementById('brand-logo-preview-img');

        if (logo) {
            if (logoPreviewImg) logoPreviewImg.src = logo;
            if (logoPreviewContainer) logoPreviewContainer.style.display = 'flex';
            if (logoDropzone) logoDropzone.style.display = 'none';
        } else {
            if (logoPreviewContainer) logoPreviewContainer.style.display = 'none';
            if (logoDropzone) logoDropzone.style.display = 'block';
        }

        // Card BG uploader UI sync
        const cardBgDropzone = document.getElementById('card-bg-dropzone');
        const cardBgPreviewContainer = document.getElementById('card-bg-preview-container');
        const cardBgPreviewImg = document.getElementById('card-bg-preview-img');

        if (cardBgImage) {
            if (cardBgPreviewImg) cardBgPreviewImg.src = cardBgImage;
            if (cardBgPreviewContainer) cardBgPreviewContainer.style.display = 'flex';
            if (cardBgDropzone) cardBgDropzone.style.display = 'none';
        } else {
            if (cardBgPreviewContainer) cardBgPreviewContainer.style.display = 'none';
            if (cardBgDropzone) cardBgDropzone.style.display = 'block';
        }

        // Render categories UI in settings
        renderCategorySettings();
        applyBrandSettings();
    }
}

// Sync fiscal settings inputs with loaded fiscal config
async function syncFiscalSettingsInputs() {
    try {
        const config = await loadFiscalConfig();
        const cuitEl = document.getElementById('set-fiscal-cuit');
        const posEl = document.getElementById('set-fiscal-pos');
        const ivaEl = document.getElementById('set-fiscal-iva');
        const envEl = document.getElementById('set-fiscal-env');
        const certEl = document.getElementById('set-fiscal-cert');
        const keyEl = document.getElementById('set-fiscal-key');
        const umbralEl = document.getElementById('set-fiscal-umbral-cf');
        if (umbralEl) umbralEl.value = (state.settings && state.settings.fiscalUmbralConsumidorFinal) || '';

        if (config) {
            if (cuitEl) cuitEl.value = config.cuit || "";
            if (posEl) posEl.value = config.pos_number || 1;
            if (ivaEl) ivaEl.value = config.iva_condition || "";
            if (envEl) envEl.value = config.environment || "homologacion";
            if (certEl) certEl.value = config.certificate_text || "";
            if (keyEl) keyEl.value = config.private_key_text || "";

            // Mostrar advertencia si el certificado expira pronto (< 30 días)
            const warningId = 'fiscal-cert-warning';
            let warningEl = document.getElementById(warningId);
            if (config.cert_expires_at) {
                const expDate = new Date(config.cert_expires_at);
                const daysLeft = Math.ceil((expDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
                
                if (daysLeft <= 30) {
                    if (!warningEl) {
                        warningEl = document.createElement('div');
                        warningEl.id = warningId;
                        warningEl.className = 'alert alert-warning';
                        warningEl.style.cssText = 'background: rgba(245, 158, 11, 0.15); border: 1px solid #f59e0b; padding: 10px; border-radius: 6px; color: #f59e0b; margin-bottom: 15px; font-size: 13px; display: flex; align-items: center; gap: 8px;';
                        const form = document.getElementById('settings-fiscal-form');
                        if (form) form.insertBefore(warningEl, form.firstChild);
                    }
                    warningEl.innerHTML = `⚠️ <span>El certificado digital expira en <strong>${daysLeft} días</strong> (el ${expDate.toLocaleDateString()}). Renuévelo pronto para evitar interrupción del servicio.</span>`;
                    warningEl.style.display = 'flex';
                } else {
                    if (warningEl) warningEl.style.display = 'none';
                }
            } else {
                if (warningEl) warningEl.style.display = 'none';
            }
        } else {
            if (cuitEl) cuitEl.value = "";
            if (posEl) posEl.value = 1;
            if (ivaEl) ivaEl.value = "";
            if (envEl) envEl.value = "homologacion";
            if (certEl) certEl.value = "";
            if (keyEl) keyEl.value = "";
            const warningEl = document.getElementById('fiscal-cert-warning');
            if (warningEl) warningEl.style.display = 'none';
        }
    } catch (e) {
        console.error("Error al sincronizar inputs fiscales:", e);
    }
}

// Load DB from Supabase or fallback to LocalStorage/Demo Data
// Load DB from Supabase or fallback to LocalStorage/Demo Data
async function loadDatabase() {
    if (supabaseSyncActive && myStoreId) {
        console.log("Database already loaded and synced with Supabase. Skipping reload.");
        return;
    }
    resetStateToDefault(); // Clean local memory first to prevent leakage
    const session = (!isLocalOfflineMode && supabaseClient) ? (await supabaseClient.auth.getSession()).data.session : null;
    
    // Check if we have unsynced local data that must be pushed first
    const needsSync = !isLocalOfflineMode && myStoreId && localStorage.getItem('dhmotopartes_needs_sync_' + myStoreId) === 'true';
    
    if (needsSync) {
        console.log("Unsynced local changes detected. Loading from LocalStorage first to prevent data loss.");
        const localData = localStorage.getItem(getStorageKey());
        if (localData) {
            try {
                state = ensureStateProperties(JSON.parse(localData));
                syncSettingsInputs();
                await syncFiscalSettingsInputs();
                renderApp();
                
                // If we are online, attempt to sync now
                if (supabaseInitialized && session && session.user && window.navigator.onLine) {
                    updateSidebarStatus('pending', "Sincronizando...");
                    await saveDatabase();
                } else {
                    updateSidebarStatus('pending', "Modo Offline (Pendiente)");
                }
                
                // Set up subscription after successful sync
                if (localStorage.getItem('dhmotopartes_needs_sync_' + myStoreId) !== 'true') {
                    setupSupabaseRealtime();
                }
                return;
            } catch (e) {
                console.error("Error parsing local database during offline recovery:", e);
            }
        }
    }

    if (!isLocalOfflineMode && supabaseInitialized && session && session.user) {
        try {
            if (!supabaseSyncActive && myStoreId) {
                // Load current global state
                const { data, error } = await supabaseClient
                    .from('store_states')
                    .select('state')
                    .eq('store_id', myStoreId)
                    .single();

                if (error) {
                    if (error.code === 'PGRST116') {
                        // Store state row doesn't exist yet, we will create it when saving
                        console.log("No existe estado previo para esta tienda. Iniciando vacío.");
                        state.products = [];
                        state.sales = [];
                        state.customers = [];
                        state.cashMovements = [];
                        state.suppliers = [];
                        if (currentUserProfile && currentUserProfile.stores && currentUserProfile.stores.name) {
                            state.settings.storeName = currentUserProfile.stores.name;
                        }
                        saveLocalCache(getStorageKey(), state);
                        syncSettingsInputs();
                        await syncFiscalSettingsInputs();
                        renderApp();
                    } else {
                        throw error;
                    }
                } else if (data && data.state) {
                    const incomingState = ensureStateProperties(data.state);
                    const incomingHasData = (incomingState.products && incomingState.products.length > 0) ||
                        (incomingState.sales && incomingState.sales.length > 0) ||
                        (incomingState.customers && incomingState.customers.length > 0);
                    const prevRaw = localStorage.getItem(getStorageKey());
                    if (!incomingHasData && prevRaw) {
                        try {
                            const prevParsed = JSON.parse(prevRaw);
                            const prevHasData = (prevParsed.products && prevParsed.products.length > 0) ||
                                (prevParsed.sales && prevParsed.sales.length > 0);
                            if (prevHasData) {
                                localStorage.setItem(`dhmotopartes_emergency_backup_${myStoreId}`, prevRaw);
                                console.warn("La nube devolvió estado vacío; copia previa resguardada en dhmotopartes_emergency_backup_" + myStoreId);
                            }
                        } catch (backupErr) { }
                    }

                    state = incomingState;
                    setSyncBase(incomingState);
                    if (currentUserProfile && currentUserProfile.stores && currentUserProfile.stores.name) {
                        if (!state.settings.storeName || state.settings.storeName === "Bigtech") {
                            state.settings.storeName = currentUserProfile.stores.name;
                        }
                    }
                    // Keep an offline snapshot in LocalStorage for seamless offline startup
                    saveLocalCache(getStorageKey(), state);
                    syncSettingsInputs();
                    await syncFiscalSettingsInputs();
                    renderApp();
                    checkMissedDailyAutoBackup();
                }

                setupSupabaseRealtime();
            }
            updateSidebarStatus('online', "Conectado Nube");
            return;
        } catch (e) {
            console.warn("No se pudo cargar desde Supabase, intentando caché local offline:", e);
            const cachedLocal = localStorage.getItem(getStorageKey());
            if (cachedLocal) {
                try {
                    state = ensureStateProperties(JSON.parse(cachedLocal));
                    syncSettingsInputs();
                    await syncFiscalSettingsInputs();
                    renderApp();
                    updateSidebarStatus('offline', "Modo Offline (Caché)");
                    return;
                } catch (parseErr) {
                    console.error("Error al leer caché local de tienda:", parseErr);
                }
            }
        }
    }

    // Public Guest Visitor Mode (Unauthenticated Web Catalog, skipped in explicit Local Offline Mode)
    if (!isLocalOfflineMode && supabaseInitialized && (!session || !session.user) && window.navigator.onLine) {
        try {
            const publicStoreId = '3cd7c0ff-735b-430f-8da6-c538e4d5ed77';
            const { data, error } = await supabaseClient.rpc('get_public_catalog', { target_store_id: publicStoreId });
            if (!error && data) {
                if (data.products && data.products.length > 0) {
                    state.products = data.products;
                }
                if (data.categories && data.categories.length > 0) {
                    state.settings.categories = data.categories;
                }
                console.log("Catálogo público de DHMotopartes cargado desde la nube con éxito.");
                syncSettingsInputs();
                await syncFiscalSettingsInputs();
                return;
            }
        } catch (pubErr) {
            console.warn("No se pudo cargar el catálogo público remoto:", pubErr);
        }
    }

    updateSidebarStatus('offline', "Modo Local");
    let loadedLocal = false;
    
    // First try to fetch from local server API (/api/db)
    try {
        const response = await fetch('/api/db', {
            method: 'GET',
            headers: { 'Cache-Control': 'no-cache' }
        });
        if (response.ok) {
            const serverDb = await response.json();
            if (serverDb && (serverDb.products || serverDb.sales)) {
                state = ensureStateProperties(serverDb);
                saveLocalCache(getStorageKey(), state);
                console.log("Base de datos cargada con éxito desde el servidor local API (/api/db)");
                loadedLocal = true;
            }
        }
    } catch (err) {
        console.warn("Servidor local API no disponible. Usando LocalStorage:", err);
    }

    if (!loadedLocal) {
        const localData = localStorage.getItem(getStorageKey());
        if (localData) {
            try {
                state = ensureStateProperties(JSON.parse(localData));
            } catch (e) {
                console.error("Error al procesar base de datos local. Usando datos vacíos.", e);
                state = ensureStateProperties(null);
                if (!myStoreId) {
                    loadDemoData();
                }
            }
        } else {
            state = ensureStateProperties(null);
            if (!myStoreId) {
                loadDemoData();
            }
        }
    }
    syncSettingsInputs();
    await syncFiscalSettingsInputs();
}

/* ==========================================================================
   SINCRONIZACIÓN ENTRE COMPUTADORAS: FUSIÓN DE 3 VÍAS
   --------------------------------------------------------------------------
   "Base" = cómo estaban los datos en la última sincronización exitosa.
   Ante una colisión (otra PC guardó antes), cada cambio se compara contra la base:
   - Si solo una PC cambió un campo, se conserva ese cambio.
   - Stock, deuda y puntos se suman como DIFERENCIAS: nube + (local - base).
     Así, si una PC vendió 2 y otra 3, se descuentan 5 (sin perder ni duplicar).
   - Si las dos cambiaron el mismo campo, gana la edición más reciente (updatedAt)
     o, sin esa información, la que ya estaba en la nube.
   - Altas y bajas de cada lado se respetan.
   ========================================================================== */
let syncBaseState = null;

const SYNC_DELTA_FIELDS = {
    'products[]': ['stock', 'stockWholesale'],
    'products[].variants[]': ['stock'],
    'customers[]': ['deuda', 'points']
};
const SYNC_NON_NEGATIVE = new Set(['stock', 'stockWholesale', 'points']);

function syncStableStringify(value) {
    if (value === undefined) return 'undefined';
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(syncStableStringify).join(',') + ']';
    return '{' + Object.keys(value).filter(k => value[k] !== undefined).sort()
        .map(k => JSON.stringify(k) + ':' + syncStableStringify(value[k])).join(',') + '}';
}
function syncEqual(a, b) { return syncStableStringify(a) === syncStableStringify(b); }
function syncClone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
function syncIsPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function syncIsIdList(arr) {
    return Array.isArray(arr) && arr.length > 0 &&
        arr.every(x => syncIsPlainObject(x) && x.id !== undefined && x.id !== null);
}

function syncMergeList(b, l, r, path) {
    const key = (x) => String(x.id);
    const bm = new Map((b || []).filter(syncIsPlainObject).map(x => [key(x), x]));
    const lm = new Map((l || []).filter(syncIsPlainObject).map(x => [key(x), x]));
    const rKeys = new Set();
    const out = [];
    (r || []).forEach(item => {
        if (!syncIsPlainObject(item)) { out.push(syncClone(item)); return; }
        const id = key(item);
        rKeys.add(id);
        if (lm.has(id)) {
            out.push(syncMergeObject(bm.get(id) || {}, lm.get(id), item, path));
        } else if (!bm.has(id)) {
            out.push(syncClone(item)); // alta en la otra PC
        }
        // si estaba en la base y no está en local: se borró en esta PC -> no se agrega
    });
    (l || []).forEach(item => {
        if (!syncIsPlainObject(item)) return;
        const id = key(item);
        if (!rKeys.has(id) && !bm.has(id)) out.push(syncClone(item)); // alta en esta PC
        // si estaba en la base y no está en la nube: se borró en la otra PC -> no se agrega
    });
    return out;
}

function syncMergeValue(b, l, r, path, preferLocal) {
    if (syncEqual(l, b)) return syncClone(r);
    if (syncEqual(r, b)) return syncClone(l);
    if (syncEqual(l, r)) return syncClone(r);
    // Las dos PCs cambiaron el valor de forma distinta
    const anyIdList = syncIsIdList(b) || syncIsIdList(l) || syncIsIdList(r);
    if ((Array.isArray(l) || l === undefined) && (Array.isArray(r) || r === undefined) && anyIdList) {
        return syncMergeList(Array.isArray(b) ? b : [], l || [], r || [], path + '[]');
    }
    if (syncIsPlainObject(l) && syncIsPlainObject(r)) {
        return syncMergeObject(syncIsPlainObject(b) ? b : {}, l, r, path);
    }
    return syncClone(preferLocal ? l : r);
}

function syncMergeObject(b, l, r, path) {
    const deltaFields = SYNC_DELTA_FIELDS[path] || [];
    const lTime = Number(l && l.updatedAt) || 0;
    const rTime = Number(r && r.updatedAt) || 0;
    const preferLocal = lTime > rTime;
    const baseNoImage = !!(b && b.__baseNoImage);
    const out = {};
    const keys = new Set([...Object.keys(l || {}), ...Object.keys(r || {})]);
    keys.forEach(k => {
        if (k.startsWith('__')) return;
        const bv = b ? b[k] : undefined;
        const lv = l ? l[k] : undefined;
        const rv = r ? r[k] : undefined;
        let res;
        if (k === 'image' && baseNoImage) {
            // La base guardada no incluye imágenes: decide la edición más reciente
            res = syncEqual(lv, rv) ? rv : (preferLocal ? lv : rv);
        } else if (deltaFields.includes(k) && typeof lv === 'number' && typeof rv === 'number' && typeof bv === 'number'
            && !syncEqual(lv, bv) && !syncEqual(rv, bv)) {
            res = Math.round((rv + (lv - bv)) * 1000) / 1000;
            if (SYNC_NON_NEGATIVE.has(k)) res = Math.max(0, res);
        } else {
            res = syncMergeValue(bv, lv, rv, path === 'root' ? k : `${path}.${k}`, preferLocal);
        }
        if (res !== undefined) out[k] = res;
    });
    // Claves borradas en esta PC (estaban en la base, ya no en local, y la nube no las cambió)
    if (b && l) {
        Object.keys(b).forEach(k => {
            if (!(k in l) && k in out && syncEqual(r[k], b[k])) delete out[k];
        });
    }
    return out;
}

/**
 * Fusiona el estado local con el de la nube tomando como referencia la base común.
 * Función pura: no modifica sus argumentos.
 */
function mergeStates3Way(base, local, remote) {
    const merged = syncMergeObject(base || {}, local || {}, remote || {}, 'root');
    merged.version = remote && remote.version !== undefined ? remote.version : merged.version;
    // Recalcular totales de productos con talles/colores
    (merged.products || []).forEach(p => { if (productHasVariants(p)) syncProductStockFromVariants(p); });
    return merged;
}

function getSyncBaseStorageKey() {
    return myStoreId ? `dhmotopartes_sync_base_${myStoreId}` : null;
}

// Guarda la base en memoria (completa) y en localStorage (sin imágenes, para ahorrar espacio)
function setSyncBase(st) {
    syncBaseState = st ? syncClone(st) : null;
    const storageKey = getSyncBaseStorageKey();
    if (!storageKey) return;
    try {
        if (!st) { localStorage.removeItem(storageKey); return; }
        const light = syncClone(st);
        (light.products || []).forEach(p => {
            if (p && p.image) { delete p.image; p.__baseNoImage = true; }
        });
        const raw = JSON.stringify(light);
        // La copia en disco es solo un extra (la base completa vive en memoria):
        // si es grande no se guarda, para no quitarle espacio a la copia de la tienda.
        if (raw.length > 1024 * 1024) { localStorage.removeItem(storageKey); return; }
        localStorage.setItem(storageKey, raw);
    } catch (e) {
        try { localStorage.removeItem(storageKey); } catch (e2) { /* ignorar */ }
        console.warn('No se pudo guardar la base de sincronización en localStorage:', e);
    }
}

function getSyncBase() {
    if (syncBaseState) return syncBaseState;
    const storageKey = getSyncBaseStorageKey();
    if (!storageKey) return null;
    try {
        const raw = localStorage.getItem(storageKey);
        return raw ? JSON.parse(raw) : null;
    } catch (e) {
        return null;
    }
}

/* ==========================================================================
   AVISO VISIBLE CUANDO NO SE PUEDE GUARDAR EN LA NUBE
   - 'offline'  (amarillo): sin internet; se guardó en esta PC y se sube después.
   - 'rejected' (rojo): la nube rechazó el guardado; se muestra el motivo.
   Queda visible hasta el próximo guardado exitoso.
   ========================================================================== */
function showCloudSaveProblem(kind, message) {
    let bar = document.getElementById('cloud-save-alert');
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'cloud-save-alert';
        bar.setAttribute('role', 'alert');
        bar.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:100000;' +
            'max-width:min(720px,calc(100vw - 32px));display:flex;align-items:flex-start;gap:10px;padding:12px 14px;' +
            'border-radius:10px;font-size:13.5px;line-height:1.4;box-shadow:0 10px 30px rgba(0,0,0,.35);color:#fff;';
        document.body.appendChild(bar);
    }
    const isOffline = kind === 'offline';
    bar.style.background = isOffline ? '#b45309' : '#b91c1c';
    bar.style.border = '1px solid ' + (isOffline ? '#f59e0b' : '#ef4444');
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    bar.innerHTML = `
        <span style="font-size:18px;line-height:1;">${isOffline ? '⚠' : '⛔'}</span>
        <div style="flex:1;">
            <strong>${isOffline ? 'Sin conexión con la nube' : 'No se pudo guardar en la nube'}</strong><br>
            <span>${esc(message)}</span>
        </div>
        <button type="button" id="cloud-save-alert-retry" style="background:rgba(255,255,255,.18);color:#fff;border:1px solid rgba(255,255,255,.4);border-radius:6px;padding:4px 10px;cursor:pointer;white-space:nowrap;">Reintentar</button>
        <button type="button" id="cloud-save-alert-close" title="Ocultar" style="background:none;border:none;color:#fff;font-size:18px;cursor:pointer;line-height:1;">×</button>`;
    bar.hidden = false;
    document.getElementById('cloud-save-alert-retry').onclick = () => { saveDatabase(); };
    document.getElementById('cloud-save-alert-close').onclick = () => { bar.hidden = true; };
}

function clearCloudSaveProblem() {
    const bar = document.getElementById('cloud-save-alert');
    if (bar) bar.hidden = true;
}

// Guardado tras una eliminación confirmada por el usuario (un producto o cliente).
// Permite que la tienda quede vacía si era el último elemento (ej: borrar el único
// producto), sin desactivar la protección contra guardados vacíos accidentales.
async function saveDatabaseAfterUserDelete() {
    window._allowEmptyAfterUserDelete = true;
    try {
        await saveDatabase();
    } finally {
        window._allowEmptyAfterUserDelete = false;
    }
}

// Save DB state to LocalStorage and background push to Supabase
async function saveDatabase(retryCount = 0) {
    if (currentUserRole === 'saas_admin') return;
    if (retryCount > 3) {
        console.error("Demasiadas colisiones de red, abortando guardado.");
        isSyncing = false;
        showCloudSaveProblem('rejected', 'Otras computadoras están guardando cambios al mismo tiempo. Tus cambios quedaron en esta PC: tocá Reintentar en unos segundos.');
        return;
    }

    // Save to LocalStorage immediately to guarantee no data loss
    saveLocalCache(getStorageKey(), state);

    const session = (!isLocalOfflineMode && supabaseClient) ? (await supabaseClient.auth.getSession()).data.session : null;
    if (!isLocalOfflineMode && supabaseInitialized && session && session.user && myStoreId) {
        if (!window.navigator.onLine) {
            localStorage.setItem('dhmotopartes_needs_sync_' + myStoreId, 'true');
            updateSidebarStatus('pending', "Modo Offline (Pendiente)");
            showCloudSaveProblem('offline', 'Los cambios se guardaron en esta computadora y se subirán solos cuando vuelva internet.');
            return;
        }

        const isStateEmpty = (!state.products || state.products.length === 0) &&
            (!state.sales || state.sales.length === 0) &&
            (!state.customers || state.customers.length === 0);
        if (isStateEmpty && !window._explicitResetConfirmed && !window._allowEmptyAfterUserDelete) {
            console.warn("Guardado bloqueado en la nube: intento de guardar estado vacío sin confirmación explícita.");
            showCloudSaveProblem('rejected', 'Se bloqueó subir la tienda vacía (sin productos, ventas ni clientes) para evitar un borrado accidental. Si querés borrar algo, hacelo desde Inventario o Clientes.');
            return;
        }

        isSyncing = true;
        try {
            let oldVersion = state.version || 0;
            state.version = oldVersion + 1;
            // Copia exacta de lo que se envía: será la nueva base si el guardado sale bien
            const sentSnapshot = syncClone(state);

            if (oldVersion === 0) {
                // Verificar si ya existe un estado con datos en la nube antes de hacer upsert
                const existingRes = await supabaseClient
                    .from('store_states')
                    .select('state')
                    .eq('store_id', myStoreId)
                    .maybeSingle();

                const existingState = existingRes && existingRes.data ? existingRes.data.state : null;
                const existingHasData = existingState && (
                    (existingState.version || 0) > 0 ||
                    (existingState.products && existingState.products.length > 0) ||
                    (existingState.sales && existingState.sales.length > 0)
                );

                if (existingHasData && !window._explicitResetConfirmed) {
                    console.warn("Protección anti-sobrescritura: la tienda ya tiene datos en Supabase. Sincronizando versión antes de guardar...");
                    state.version = existingState.version || 1;
                    // Forzar rama de colisión en el siguiente intento para fusionar en vez de pisar
                    isSyncing = false;
                    return saveDatabase(retryCount + 1);
                }

                // Primera vez que se guarda (creacion) o reinicio explícito confirmado
                const { error } = await supabaseClient
                    .from('store_states')
                    .upsert({ store_id: myStoreId, state: sentSnapshot, updated_at: new Date().toISOString() });
                if (error) throw error;
            } else {
                // Actualización con Bloqueo Optimista (Optimistic Locking)
                const { data, error } = await supabaseClient
                    .from('store_states')
                    .update({ state: sentSnapshot, updated_at: new Date().toISOString() })
                    .eq('store_id', myStoreId)
                    .eq('state->>version', oldVersion.toString())
                    .select();

                if (error) throw error;

                if (!data || data.length === 0) {
                    // COLISION DETECTADA: Otra computadora guardó antes.
                    console.warn("Colisión detectada. Fusionando datos automáticamente...");
                    state.version = oldVersion; // Revertir versión local

                    // 1. Obtener estado más reciente de la nube
                    const dbRes = await supabaseClient.from('store_states').select('state').eq('store_id', myStoreId).single();
                    if (dbRes.error) throw dbRes.error;
                    let dbState = ensureStateProperties(dbRes.data.state);

                    // 2a. Fusión de 3 vías contra la base de la última sincronización
                    const syncBase = getSyncBase();
                    if (syncBase) {
                        console.log("Fusión de 3 vías: combinando cambios de esta PC con los de la nube.");
                        state = mergeStates3Way(syncBase, state, dbState);
                        setSyncBase(dbState); // la nueva base común es lo que había en la nube
                        saveLocalCache(getStorageKey(), state);
                        syncSettingsInputs();
                        renderApp();
                        isSyncing = false;
                        return saveDatabase(retryCount + 1);
                    }

                    // 2b. Sin base conocida (versión anterior): fusionar solo los datos locales nuevos en el dbState
                    const dbSaleIds = new Set((dbState.sales || []).map(s => s.id));
                    const newLocalSales = (state.sales || []).filter(s => !dbSaleIds.has(s.id));
                    
                    const dbCashIds = new Set((dbState.cashMovements || []).map(m => m.id));
                    const newLocalCash = (state.cashMovements || []).filter(m => !dbCashIds.has(m.id));

                    const dbClosureIds = new Set((dbState.cashClosures || []).map(c => c.id));
                    const newLocalClosures = (state.cashClosures || []).filter(c => !dbClosureIds.has(c.id));

                    const dbCustIds = new Set((dbState.customers || []).map(c => c.id));
                    const newLocalCust = (state.customers || []).filter(c => !dbCustIds.has(c.id));

                    const dbSuppIds = new Set((dbState.suppliers || []).map(s => s.id));
                    const newLocalSupp = (state.suppliers || []).filter(s => !dbSuppIds.has(s.id));

                    const dbProdIds = new Set((dbState.products || []).map(p => p.id));
                    const newLocalProducts = (state.products || []).filter(p => !dbProdIds.has(p.id));

                    // Clonamos dbState para que sea nuestro nuevo state base
                    let mergedState = JSON.parse(JSON.stringify(dbState));
                    if (!mergedState.sales) mergedState.sales = [];
                    if (!mergedState.cashMovements) mergedState.cashMovements = [];
                    if (!mergedState.cashClosures) mergedState.cashClosures = [];
                    if (!mergedState.customers) mergedState.customers = [];
                    if (!mergedState.suppliers) mergedState.suppliers = [];
                    if (!mergedState.products) mergedState.products = [];

                    // Añadimos lo nuestro
                    mergedState.sales.push(...newLocalSales);
                    mergedState.cashMovements.push(...newLocalCash);
                    mergedState.cashClosures.push(...newLocalClosures);
                    mergedState.customers.push(...newLocalCust);
                    mergedState.suppliers.push(...newLocalSupp);
                    mergedState.products.push(...newLocalProducts);

                    // Ajustamos el stock en base a nuestras ventas nuevas que no estaban en la BD
                    for (let sale of newLocalSales) {
                        if(sale.items) {
                            for (let item of sale.items) {
                                let prod = mergedState.products.find(p => p.id === item.id);
                                if (prod) {
                                    const saleStockSource = sale.stockSource || 'local';
                                    if (saleStockSource === 'wholesale') {
                                        prod.stockWholesale = Math.max(0, Math.round(((prod.stockWholesale || 0) - item.quantity) * 1000) / 1000);
                                    } else if (item.variantId && applyVariantStockDelta(prod, item.variantId, -item.quantity)) {
                                        // Variante talle/color ajustada
                                    } else {
                                        prod.stock = Math.max(0, Math.round((prod.stock - item.quantity) * 1000) / 1000);
                                    }
                                }
                            }
                        }
                    }

                    // 3. Asumimos el nuevo estado y reintentamos guardar
                    state = mergedState;
                    saveLocalCache(getStorageKey(), state); // Guardar estado fusionado en local
                    syncSettingsInputs();
                    renderApp();
                    
                    isSyncing = false;
                    return saveDatabase(retryCount + 1);
                }
            }

            // Si llegamos acá, se guardó bien en la nube. Actualizamos localStorage y limpiamos bandera de sync.
            localStorage.removeItem('dhmotopartes_needs_sync_' + myStoreId);
            saveLocalCache(getStorageKey(), state);
            setSyncBase(sentSnapshot);
            updateSidebarStatus('online', "Conectado Nube");
            clearCloudSaveProblem();
            console.log("Database synchronized to Supabase successfully.");
            setupSupabaseRealtime();
        } catch (err) {
            console.error("Could not sync to Supabase:", err);
            // Revertir versión si hubo error de red
            if (state.version) state.version -= 1;
            localStorage.setItem('dhmotopartes_needs_sync_' + myStoreId, 'true');
            saveLocalCache(getStorageKey(), state);
            if (isNetworkOfflineError(err)) {
                updateSidebarStatus('pending', "Modo Offline (Pendiente)");
                showCloudSaveProblem('offline', 'Los cambios se guardaron en esta computadora y se subirán solos cuando vuelva internet.');
            } else {
                updateSidebarStatus('pending', "Cambios sin subir");
                showCloudSaveProblem('rejected', 'La nube rechazó el guardado: ' + ((err && (err.message || err.details)) || err) + '. Tus cambios quedaron solo en esta computadora.');
            }
        } finally {
            isSyncing = false;
        }
    } else {
        // En Modo Local sin conexión
        saveLocalCache(getStorageKey(), state);
        fetch('/api/db', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(state)
        }).catch(err => {
            console.warn("Could not save to remote local server, saved to LocalStorage only:", err);
        });
    }
}

// Populate database with mock data for motorcycle shop
function loadDemoData() {
    state.products = [
        { id: "p1", sku: "REP-BUJ-NGK", name: "Bujía NGK CPR8EA-9 (Honda Titan/FZ16)", category: "Sistema Eléctrico", cost: 450, price: 850, stock: 42, stockMin: 10, image: "" },
        { id: "p2", sku: "REP-FIL-ACE", name: "Filtro de Aceite Honda Tornado XR 250", category: "Repuestos de Motor", cost: 650, price: 1200, stock: 22, stockMin: 5, image: "" },
        { id: "p3", sku: "REP-PAS-FRE", name: "Pastillas de Freno Cobreq YBR 125/Fazer", category: "Frenos", cost: 1100, price: 2200, stock: 15, stockMin: 8, image: "" },
        { id: "p4", sku: "REP-KIT-TRA", name: "Kit Transmisión Completo Rouser NS 200 (DID)", category: "Transmisión", cost: 7800, price: 12500, stock: 4, stockMin: 3, image: "" },
        { id: "p5", sku: "HER-LLA-ALL", name: "Juego de Llaves Allen L-Wrench (9 Piezas)", category: "Herramientas", cost: 2700, price: 4500, stock: 12, stockMin: 4, image: "" },
        { id: "p6", sku: "HER-EXT-VOL", name: "Extractor de Volante Magneto Universal", category: "Herramientas", cost: 3800, price: 6200, stock: 2, stockMin: 2, image: "" },
        { id: "p7", sku: "ACC-CAS-REV", name: "Casco Rebatible Hawk Revo Negro Mate L", category: "Accesorios", cost: 19000, price: 28900, stock: 6, stockMin: 2, image: "" },
        { id: "p8", sku: "REP-CAB-EMB", name: "Cable de Embrague Corven Triax 150", category: "Transmisión", cost: 500, price: 1100, stock: 0, stockMin: 5, image: "" },
        { id: "p9", sku: "REP-BTE-YUAS", name: "Batería Yuasa 12V 7Ah YTX7L-BS", category: "Sistema Eléctrico", cost: 13500, price: 19500, stock: 9, stockMin: 3, image: "" },
        { id: "p10", sku: "HER-COR-CAD", name: "Corta Cadena Profesional Mecánico", category: "Herramientas", cost: 2000, price: 3400, stock: 15, stockMin: 5, image: "" },
        { id: "p11", sku: "LIQ-ACE-SUE", name: "Aceite Mineral 20W50 Suelto (Lts)", category: "Repuestos de Motor", cost: 1200, price: 2500, priceWholesale: 2100, stock: 45.5, stockMin: 10, isFractional: true, image: "" }
    ];

    state.customers = [
        { id: "c1", name: "Martín Gómez (Taller El Rayo)", phone: "+54 9 11 4444-5555", email: "tallerelrayo@gmail.com", points: 150, dateRegistered: "2026-01-15" },
        { id: "c2", name: "Sofía Rodríguez", phone: "+54 9 11 9999-8888", email: "sofia.rod@outlook.com", points: 45, dateRegistered: "2026-03-22" },
        { id: "c3", name: "Juan Carlos Depetris", phone: "+54 9 11 3333-2222", email: "jc.depetris@yahoo.com.ar", points: 10, dateRegistered: "2026-04-10" }
    ];

    // Generate sales for the last 7 days to populate the chart
    state.sales = [];
    const today = new Date();
    const daysData = [
        { daysAgo: 6, total: 32000, qty: 3 },
        { daysAgo: 5, total: 45000, qty: 4 },
        { daysAgo: 4, total: 18000, qty: 2 },
        { daysAgo: 3, total: 62000, qty: 5 },
        { daysAgo: 2, total: 41000, qty: 4 },
        { daysAgo: 1, total: 83000, qty: 7 },
        { daysAgo: 0, total: 54000, qty: 4 }
    ];

    daysData.forEach(day => {
        const saleDate = new Date(today);
        saleDate.setDate(today.getDate() - day.daysAgo);

        state.sales.push({
            id: `V-100${day.daysAgo}`,
            date: saleDate.toISOString(),
            customerId: "c1",
            customerName: "Martín Gómez (Taller El Rayo)",
            items: [
                { id: "p1", name: "Bujía NGK CPR8EA-9", price: 850, quantity: 4 },
                { id: "p4", name: "Kit Transmisión NS 200", price: 12500, quantity: 1 }
            ],
            subtotal: 15900,
            discount: 0,
            tax: 2385,
            total: 18285,
            paymentMethod: "card",
            amountReceived: 18285,
            changeReturned: 0,
            status: "completed"
        });

        // Adjust the total sum for demo purposes
        state.sales[state.sales.length - 1].total = day.total;
    });

    state.cashMovements = [
        {
            id: "cm_demo_1",
            date: new Date(today.getTime() - 3600000 * 24 * 3).toISOString(), // 3 days ago
            type: "inflow",
            amount: 5000.00,
            concept: "Apertura de caja - Caja Inicial",
            notes: "Caja chica de apertura"
        },
        {
            id: "cm_demo_2",
            date: new Date(today.getTime() - 3600000 * 24 * 2).toISOString(), // 2 days ago
            type: "outflow",
            amount: 1500.00,
            concept: "Pago de flete / Envío de repuestos urgentes",
            notes: "Flete Moto Express"
        }
    ];

    state.cart = [];
    saveDatabase();
}

