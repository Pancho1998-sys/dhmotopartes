/* ==========================================================================
   9. SUPERADMIN CASHIER MANAGEMENT PANEL
   ========================================================================== */
async function renderCajerosList() {
    if (!supabaseInitialized || currentUserRole !== 'superadmin') return;

    const tbody = document.getElementById('cajeros-table-body');
    if (!tbody) return;

    tbody.innerHTML = `
        <tr>
            <td colspan="5" class="text-center text-muted" style="padding: 20px;">
                <i data-lucide="loader" class="animate-spin" style="animation: spin 1s linear infinite;"></i> Cargando personal...
            </td>
        </tr>
    `;
    if (window.lucide) lucide.createIcons();

    try {
        const { data: profiles, error } = await supabaseClient
            .from('user_profiles')
            .select('*')
            .order('email', { ascending: true });

        if (error) throw error;

        if (!profiles || profiles.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="5" class="text-center text-muted" style="padding: 20px;">
                        No hay personal registrado.
                    </td>
                </tr>
            `;
            return;
        }

        const session = (await supabaseClient.auth.getSession()).data.session;
        const currentUid = session ? session.user.id : null;

        let rowsHtml = '';
        profiles.forEach(p => {
            const isSelf = p.id === currentUid;
            const selectDisabled = isSelf ? 'disabled' : '';

            rowsHtml += `
                <tr>
                    <td style="font-weight: 600;">${p.email}</td>
                    <td>${p.dni || '-'}</td>
                    <td>${p.first_name || ''} ${p.last_name || ''}</td>
                    <td>
                        <select onchange="updateCajeroRole('${p.id}', this.value)" ${selectDisabled} style="padding: 4px 8px; font-size: 12px; width: auto; height: auto;">
                            <option value="usuario" ${p.role === 'usuario' ? 'selected' : ''}>Usuario / Cliente</option>
                            <option value="admin" ${p.role === 'admin' ? 'selected' : ''}>Cajero (Admin)</option>
                            <option value="superadmin" ${p.role === 'superadmin' ? 'selected' : ''}>Superadmin</option>
                        </select>
                    </td>
                    <td class="text-center">
                        <button class="btn btn-danger btn-outline btn-icon-only" onclick="deleteCajero('${p.id}')" ${selectDisabled} title="Eliminar Cajero" style="width: 28px; height: 28px;">
                            <i data-lucide="trash-2" style="width:12px; height:12px;"></i>
                        </button>
                    </td>
                </tr>
            `;
        });
        tbody.innerHTML = rowsHtml;
        if (window.lucide) lucide.createIcons();
    } catch (err) {
        console.error("Error rendering cajeros:", err);
        tbody.innerHTML = `
            <tr>
                <td colspan="5" class="text-center text-danger" style="padding: 20px;">
                    Error al cargar personal: ${err.message}
                </td>
            </tr>
        `;
    }
}

window.updateCajeroRole = async function (userId, newRole) {
    if (!supabaseInitialized || currentUserRole !== 'superadmin') return;

    try {
        const { error } = await supabaseClient
            .from('user_profiles')
            .update({ role: newRole })
            .eq('id', userId);

        if (error) throw error;

        playScanSound('success');
        alert("Rol de usuario actualizado correctamente.");
        renderCajerosList();
    } catch (err) {
        console.error("Error updating role:", err);
        alert("Error al actualizar rol: " + err.message);
        renderCajerosList();
    }
};

window.deleteCajero = async function (userId) {
    if (!supabaseInitialized || currentUserRole !== 'superadmin') return;

    if (confirm("¿Estás seguro de que deseas eliminar este usuario del sistema? Se eliminará de la base de datos y de la autenticación.")) {
        try {
            if (supabaseAdmin) {
                const { error: authError } = await supabaseAdmin.auth.admin.deleteUser(userId);
                if (authError) throw authError;
            } else {
                const { error: dbError } = await supabaseClient
                    .from('user_profiles')
                    .delete()
                    .eq('id', userId);
                if (dbError) throw dbError;
            }

            playScanSound('fail');
            alert("Usuario eliminado correctamente.");
            renderCajerosList();
        } catch (err) {
            console.error("Error deleting cashier:", err);
            alert("Error al eliminar cajero: " + err.message);
            renderCajerosList();
        }
    }
};

function setupCajeroRegistration() {
    const form = document.getElementById('new-cajero-form');
    if (!form) return;

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (!supabaseInitialized || currentUserRole !== 'superadmin') {
            alert("Acción no permitida.");
            return;
        }

        alert("🔒 REGISTRO SEGURO ACTIVO:\n\nPara registrar un nuevo cajero en producción de forma segura (sin exponer claves secretas ni de administración en el navegador):\n\n1. Invita al usuario a tu proyecto desde el panel de Supabase (Authentication -> Users -> Invite User) enviándole un correo de acceso.\n2. Una vez que el usuario cree su cuenta, aparecerá en el listado inferior automáticamente y podrás cambiar su rol a 'Cajero' y asignarle la tienda.");
    });
}

/* ==========================================================================
   10. SAAS GLOBAL ADMIN CONTROLLERS
   ========================================================================== */
async function loadSaasStores() {
    if (!supabaseInitialized || currentUserRole !== 'saas_admin') return;

    const tbody = document.getElementById('saas-stores-table-body');
    if (!tbody) return;

    tbody.innerHTML = `
        <tr>
            <td colspan="4" class="text-center text-muted" style="padding: 20px;">
                <i data-lucide="loader" class="animate-spin" style="animation: spin 1s linear infinite;"></i> Cargando empresas...
            </td>
        </tr>
    `;
    if (window.lucide) lucide.createIcons();

    try {
        const { data: stores, error } = await supabaseClient
            .from('stores')
            .select('*')
            .order('created_at', { ascending: false });

        if (error) throw error;

        if (!stores || stores.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="4" class="text-center text-muted" style="padding: 20px;">
                        No hay empresas registradas en la plataforma.
                    </td>
                </tr>
            `;
            return;
        }

        // Estado del código de autorización de cada empresa (nunca se recibe el código)
        const pinStatus = {};
        try {
            const { data: pins, error: pinErr } = await supabaseClient.rpc('saas_get_store_pin_status');
            if (!pinErr && Array.isArray(pins)) pins.forEach(p => { pinStatus[p.store_id] = p; });
        } catch (e) { /* SQL 08 sin ejecutar: se muestra sin estado */ }

        let rowsHtml = '';
        const escHtml = (t) => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        stores.forEach(s => {
            rowsHtml += `
                <tr>
                    <td style="font-family: monospace; font-size: 12px;" class="text-muted">${s.id}</td>
                    <td style="font-weight: 600;">${escHtml(s.name)}</td>
                    <td>${new Date(s.created_at).toLocaleDateString('es-ES')}</td>
                    <td class="text-center" style="white-space: nowrap;">
                        <button class="btn btn-secondary btn-icon-only" onclick="navigator.clipboard.writeText('${s.id}')" title="Copiar ID" style="width: 28px; height: 28px;">
                            <i data-lucide="copy" style="width:12px; height:12px;"></i>
                        </button>
                        ${(() => {
                            const ps = pinStatus[s.id];
                            const has = !!(ps && ps.has_pin);
                            const locked = ps && ps.locked_until;
                            const title = has
                                ? `Código de autorización configurado${ps.pin_updated_at ? ' el ' + new Date(ps.pin_updated_at).toLocaleDateString('es-AR') : ''}${locked ? ' (BLOQUEADO por intentos fallidos)' : ''}. Clic para cambiarlo.`
                                : 'Sin código de autorización: los cajeros no pueden modificar productos. Clic para configurarlo.';
                            return `<button class="btn ${has ? 'btn-primary' : 'btn-secondary'} btn-outline btn-icon-only" data-store-id="${s.id}" data-store-name="${escHtml(s.name)}"
                                onclick="saasSetInventoryPin(this.dataset.storeId, this.dataset.storeName)"
                                title="${title}" style="width: 28px; height: 28px; margin-left: 4px;${has ? '' : ' opacity: 0.55;'}${locked ? ' border-color: #b91c1c; color: #b91c1c;' : ''}">
                                <i data-lucide="key-round" style="width:12px; height:12px;"></i>
                            </button>
                            <button class="btn btn-secondary btn-outline btn-icon-only" data-store-id="${s.id}" data-store-name="${escHtml(s.name)}"
                                onclick="saasShowAuthLog(this.dataset.storeId, this.dataset.storeName)"
                                title="Registro de autorizaciones (quién usó el código y para qué)" style="width: 28px; height: 28px; margin-left: 4px;">
                                <i data-lucide="history" style="width:12px; height:12px;"></i>
                            </button>`;
                        })()}
                        ${(() => {
                            const f = (s.features && typeof s.features === 'object') ? s.features : {};
                            const toggle = (feature, icon, label) => {
                                const on = !!f[feature];
                                return `<button class="btn ${on ? 'btn-primary' : 'btn-secondary btn-outline'} btn-icon-only" data-store-id="${s.id}" data-store-name="${escHtml(s.name)}"
                                    onclick="saasToggleStoreFeature(this.dataset.storeId, this.dataset.storeName, '${feature}', ${on ? 'false' : 'true'})"
                                    title="${label}: ${on ? 'ACTIVADO (clic para desactivar)' : 'desactivado (clic para activar)'}" style="width: 28px; height: 28px; margin-left: 4px;${on ? '' : ' opacity: 0.55;'}">
                                    <i data-lucide="${icon}" style="width:12px; height:12px;"></i>
                                </button>`;
                            };
                            return toggle('variants', 'shirt', 'Talles y colores') + toggle('inventoryPin', 'lock', 'Exigir código para modificar inventario');
                        })()}
                        <button class="btn btn-secondary btn-outline btn-icon-only" data-store-id="${s.id}" data-store-name="${escHtml(s.name)}"
                            onclick="saasMercadoPago(this.dataset.storeId, this.dataset.storeName)"
                            title="Mercado Pago: conectar la cuenta de esta empresa para cobrar con QR" style="width: 28px; height: 28px; margin-left: 4px;">
                            <i data-lucide="qr-code" style="width:12px; height:12px;"></i>
                        </button>
                        <button class="btn btn-danger btn-outline btn-icon-only" data-store-id="${s.id}" data-store-name="${escHtml(s.name)}"
                            onclick="saasResetStore(this.dataset.storeId, this.dataset.storeName)"
                            title="Limpieza Total: borra productos, ventas y clientes de esta empresa" style="width: 28px; height: 28px; margin-left: 4px;">
                            <i data-lucide="alert-octagon" style="width:12px; height:12px;"></i>
                        </button>
                    </td>
                </tr>
            `;
        });
        tbody.innerHTML = rowsHtml;
        if (window.lucide) lucide.createIcons();
    } catch (err) {
        console.error("Error loading stores:", err);
        tbody.innerHTML = `
            <tr>
                <td colspan="4" class="text-center text-danger" style="padding: 20px;">
                    Error al cargar empresas: ${err.message}
                </td>
            </tr>
        `;
    }
}

// Código de autorización de cada empresa (solo saas_admin).
// Se guarda cifrado en el servidor; el administrador de la tienda lo escribe cuando
// un cajero quiere crear, editar o eliminar productos.
window.saasSetInventoryPin = async function (storeId, storeName) {
    if (!supabaseInitialized || currentUserRole !== 'saas_admin') {
        alert('Solo el Administrador SaaS puede configurar este código.');
        return;
    }
    if (!storeId) return;

    const newPin = prompt(`Nuevo código de autorización para "${storeName}"\n\nEl administrador de la tienda lo escribe cuando un cajero quiere crear, editar o eliminar productos.\nEntre 4 y 30 caracteres. Dejalo vacío para quitar el código.`);
    if (newPin === null) return;
    const pin = newPin.trim();

    if (pin === '') {
        if (!confirm(`¿Quitar el código de "${storeName}"?\n\nSin código, los cajeros NO van a poder crear, editar ni eliminar productos.`)) return;
    } else {
        if (pin.length < 4 || pin.length > 30) {
            alert('El código debe tener entre 4 y 30 caracteres.');
            return;
        }
        const again = prompt(`Repetí el código nuevo para "${storeName}":`);
        if (again === null) return;
        if (again.trim() !== pin) {
            alert('Los códigos no coinciden. No se cambió nada.');
            return;
        }
    }

    try {
        const { error } = await supabaseClient.rpc('saas_set_store_inventory_pin', {
            target_store_id: storeId,
            new_pin: pin
        });
        if (error) throw error;

        if (typeof playScanSound === 'function') playScanSound('success');
        alert(pin
            ? `✅ Código de "${storeName}" actualizado.\nYa está activo: el código anterior dejó de funcionar.`
            : `Código de "${storeName}" eliminado.`);
        loadSaasStores();
    } catch (err) {
        console.error('Error updating inventory PIN from SaaS panel:', err);
        alert(`No se pudo actualizar el código: ${err.message}\n\nSi el error menciona una función o una columna, falta ejecutar el SQL 08 en Supabase.`);
    }
};

// Registro de autorizaciones de una empresa
window.saasShowAuthLog = async function (storeId, storeName) {
    if (!supabaseInitialized || currentUserRole !== 'saas_admin') return;
    const tbody = document.getElementById('auth-log-table-body');
    const title = document.getElementById('auth-log-title');
    if (!tbody) return;
    if (title) title.textContent = `Registro de autorizaciones — ${storeName}`;
    tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted" style="padding: 20px;">Cargando...</td></tr>';
    openModal('modal-auth-log');

    const esc = (t) => String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const actions = { create: 'Crear producto', edit: 'Editar producto', delete: 'Eliminar producto', bulk: 'Carga masiva (Excel / IA)', pin_change: 'Cambio de código' };
    try {
        const { data, error } = await supabaseClient
            .from('store_auth_log')
            .select('created_at, user_label, user_role, action, product_name, ok, reason')
            .eq('store_id', storeId)
            .order('created_at', { ascending: false })
            .limit(200);
        if (error) throw error;
        if (!data || data.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted" style="padding: 20px;">Todavía no hay autorizaciones registradas.</td></tr>';
            return;
        }
        tbody.innerHTML = data.map(r => `
            <tr>
                <td style="white-space: nowrap;">${esc(new Date(r.created_at).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }))}</td>
                <td>${esc(r.user_label)} <span class="small text-muted">(${esc(r.user_role)})</span></td>
                <td>${esc(actions[r.action] || r.action)}</td>
                <td>${esc(r.product_name || '—')}</td>
                <td class="text-center" style="font-weight: 600; color: ${r.ok ? '#059669' : '#b91c1c'};">${r.ok ? '✓ ' : '✗ '}${esc(r.reason || (r.ok ? 'Autorizado' : 'Rechazado'))}</td>
            </tr>`).join('');
    } catch (err) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center text-danger" style="padding: 20px;">No se pudo cargar el registro: ${esc(err.message)}. ¿Está ejecutado el SQL 08?</td></tr>`;
    }
};

// Activar / desactivar funciones de una empresa (talles/colores, código de inventario)
window.saasToggleStoreFeature = async function (storeId, storeName, feature, enable) {
    if (!supabaseInitialized || currentUserRole !== 'saas_admin') return;
    const labels = { variants: 'Talles y colores', inventoryPin: 'Código para modificar inventario' };
    const label = labels[feature] || feature;
    if (!confirm(`¿${enable ? 'Activar' : 'Desactivar'} "${label}" para "${storeName}"?\n\nLos usuarios de esa empresa lo verán la próxima vez que inicien sesión o recarguen.`)) return;
    try {
        const { error } = await supabaseClient.rpc('saas_set_store_feature', {
            target_store_id: storeId,
            feature,
            enabled: !!enable
        });
        if (error) throw error;
        playScanSound('success');
        loadSaasStores();
    } catch (err) {
        console.error('Error al cambiar función de tienda:', err);
        alert(`No se pudo cambiar "${label}": ${err.message || err}\n\nAsegúrate de haber ejecutado supabase/sql/07_seguridad_y_funciones.sql en Supabase.`);
    }
};

// Limpieza Total de una empresa: solo Administrador SaaS.
// La función saas_reset_store vuelve a verificar el rango en Supabase y guarda
// una copia completa en store_reset_backups antes de vaciar.
window.saasResetStore = async function (storeId, storeName) {
    if (!supabaseInitialized || currentUserRole !== 'saas_admin') {
        alert('Solo el Administrador SaaS puede ejecutar la limpieza total del sistema.');
        return;
    }
    if (!storeId) return;

    if (!confirm(`ATENCIÓN: Se eliminarán TODOS los productos, ventas y clientes de "${storeName}" de forma permanente.\n\n(Se guarda una copia de respaldo antes de borrar.)\n\n¿Deseas continuar?`)) return;

    const typed = prompt(`Para confirmar, escribe el nombre exacto de la empresa:\n\n${storeName}`);
    if (typed === null) return;
    if (typed.trim() !== String(storeName).trim()) {
        alert('El nombre no coincide. Limpieza cancelada.');
        return;
    }

    try {
        const { data, error } = await supabaseClient.rpc('saas_reset_store', { target_store_id: storeId });
        if (error) throw error;
        playScanSound('fail');
        alert(`Limpieza completada para "${storeName}".\n\n` +
              `• Productos borrados: ${data.products}\n` +
              `• Ventas borradas: ${data.sales}\n` +
              `• Clientes borrados: ${data.customers}\n\n` +
              `Respaldo guardado (ID: ${data.backup_id}).`);
    } catch (err) {
        console.error('Error en limpieza total:', err);
        alert('No se pudo ejecutar la limpieza: ' + (err.message || err));
    }
};

window.createNewSaasStore = async function () {
    if (!supabaseInitialized || currentUserRole !== 'saas_admin') return;

    const storeName = document.getElementById('saas-store-name').value.trim();
    if (!storeName) {
        alert("El nombre comercial es requerido.");
        return;
    }

    try {
        const { data, error } = await supabaseClient
            .from('stores')
            .insert([{ name: storeName }])
            .select();

        if (error) throw error;

        playScanSound('success');
        alert("Empresa creada exitosamente. El ID se mostrará en la tabla.");
        document.getElementById('saas-new-store-form').reset();
        closeModal('modal-saas-store');
        loadSaasStores();
    } catch (err) {
        console.error("Error creating store:", err);
        alert("Error al crear empresa: " + err.message);
    }
};

