/* ==========================================================================
   AUTOMATIC NIGHTLY BACKUP SYSTEM (IndexedDB + Local Server + Folder + Cloud)
   ========================================================================== */
const AUTOBACKUP_DB_NAME = 'DHMotopartesBackupsDB';
const AUTOBACKUP_DB_VERSION = 1;
const AUTOBACKUP_MAX_DAYS = 30;
let autoBackupIntervalId = null;

function getLocalDateStr(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function getLocalTimeHHMM(d = new Date()) {
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
}

function hasSubstantialStateData(st) {
    if (!st || typeof st !== 'object') return false;
    return (Array.isArray(st.products) && st.products.length > 0) ||
           (Array.isArray(st.sales) && st.sales.length > 0) ||
           (Array.isArray(st.customers) && st.customers.length > 0);
}

function getAutoBackupConfigKey() {
    return `dhmotopartes_autobackup_cfg_${getStorageKey()}`;
}

function getAutoBackupConfig() {
    const defaults = {
        enabled: true,
        hour: '21:00',
        autoDownload: false,
        lastBackupDate: '',
        lastBackupAt: '',
        lastActiveDate: '',
        dirName: ''
    };
    try {
        const raw = localStorage.getItem(getAutoBackupConfigKey());
        if (!raw) return defaults;
        return { ...defaults, ...JSON.parse(raw) };
    } catch (e) {
        return defaults;
    }
}

function saveAutoBackupConfig(cfg) {
    try {
        localStorage.setItem(getAutoBackupConfigKey(), JSON.stringify(cfg));
    } catch (e) {
        console.warn('No se pudo guardar config de backup automático:', e);
    }
}

function openAutoBackupDB() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
            reject(new Error('IndexedDB no disponible'));
            return;
        }
        const req = indexedDB.open(AUTOBACKUP_DB_NAME, AUTOBACKUP_DB_VERSION);
        req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains('backups')) {
                db.createObjectStore('backups', { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains('handles')) {
                db.createObjectStore('handles', { keyPath: 'id' });
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('Error abriendo IndexedDB'));
    });
}

async function idbPutRecord(storeName, record) {
    const db = await openAutoBackupDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(record);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
    });
}

async function idbGetRecord(storeName, key) {
    const db = await openAutoBackupDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => { db.close(); resolve(req.result || null); };
        req.onerror = () => { db.close(); reject(req.error); };
    });
}

async function idbGetAllBackupsForStore(storeKey) {
    const db = await openAutoBackupDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('backups', 'readonly');
        const req = tx.objectStore('backups').getAll();
        req.onsuccess = () => {
            db.close();
            const items = (req.result || [])
                .filter(b => b.storeKey === storeKey)
                .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
            resolve(items);
        };
        req.onerror = () => { db.close(); reject(req.error); };
    });
}

async function idbPruneBackupsForStore(storeKey) {
    const db = await openAutoBackupDB();
    const all = await new Promise((resolve, reject) => {
        const tx = db.transaction('backups', 'readonly');
        const req = tx.objectStore('backups').getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
    });
    const mine = all.filter(b => b.storeKey === storeKey).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    if (mine.length > AUTOBACKUP_MAX_DAYS) {
        const toDelete = mine.slice(AUTOBACKUP_MAX_DAYS);
        await new Promise((resolve, reject) => {
            const tx = db.transaction('backups', 'readwrite');
            const st = tx.objectStore('backups');
            toDelete.forEach(item => st.delete(item.id));
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    }
    db.close();
}

async function writeBackupToPickedDirectory(filename, jsonContent, interactive = false) {
    try {
        const rec = await idbGetRecord('handles', `dir_${getStorageKey()}`);
        if (!rec || !rec.handle) return false;
        const handle = rec.handle;
        let perm = await handle.queryPermission({ mode: 'readwrite' });
        if (perm !== 'granted' && interactive && handle.requestPermission) {
            perm = await handle.requestPermission({ mode: 'readwrite' });
        }
        if (perm !== 'granted') return false;
        const fileHandle = await handle.getFileHandle(filename, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(jsonContent);
        await writable.close();
        return true;
    } catch (e) {
        console.warn('No se pudo escribir backup en carpeta elegida:', e);
        return false;
    }
}

async function trySaveBackupToLocalServer(dateStr, snapshotState) {
    if (window.location.protocol === 'file:') return false;
    try {
        const res = await fetch('/api/backup', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ date: dateStr, state: snapshotState })
        });
        if (!res.ok) return false;
        const data = await res.json();
        return !!(data && data.saved);
    } catch (e) {
        return false;
    }
}

async function trySaveBackupToSupabaseCloud(dateStr, reason, snapshotState) {
    if (isLocalOfflineMode || !supabaseInitialized || !supabaseClient || !myStoreId || !window.navigator.onLine) {
        return false;
    }
    try {
        const session = (await supabaseClient.auth.getSession()).data.session;
        if (!session || !session.user) return false;
        const { error } = await supabaseClient
            .from('store_backups')
            .upsert({
                store_id: myStoreId,
                backup_date: dateStr,
                source: reason,
                products_count: (snapshotState.products || []).length,
                sales_count: (snapshotState.sales || []).length,
                state: snapshotState
            }, { onConflict: 'store_id,backup_date' });
        return !error;
    } catch (e) {
        return false;
    }
}

function triggerJsonDownload(filename, jsonString) {
    const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function runDailyAutoBackup(reason = 'nightly', force = false, targetDateStr = null) {
    if (currentUserRole === 'saas_admin') return false;
    if (!hasSubstantialStateData(state)) return false;

    const dateStr = targetDateStr || getLocalDateStr();
    const storeKey = getStorageKey();
    const cfg = getAutoBackupConfig();

    if (!force && cfg.lastBackupDate === dateStr && reason === 'nightly') {
        return false;
    }

    const snapshotState = JSON.parse(JSON.stringify(state));
    const jsonString = JSON.stringify(snapshotState, null, 2);
    const filename = `dhmotopartes_backup_${dateStr}.json`;

    const record = {
        id: `${storeKey}_${dateStr}`,
        storeKey,
        storeId: myStoreId || null,
        date: dateStr,
        createdAt: new Date().toISOString(),
        reason,
        productsCount: (snapshotState.products || []).length,
        salesCount: (snapshotState.sales || []).length,
        state: snapshotState
    };

    try {
        await idbPutRecord('backups', record);
        await idbPruneBackupsForStore(storeKey);
    } catch (e) {
        console.warn('Error guardando backup en IndexedDB:', e);
    }

    const savedOnServer = await trySaveBackupToLocalServer(dateStr, snapshotState);
    const savedOnPickedDir = await writeBackupToPickedDirectory(filename, jsonString, force && reason === 'manual');
    await trySaveBackupToSupabaseCloud(dateStr, reason, snapshotState);

    if (cfg.autoDownload && !savedOnServer && !savedOnPickedDir && (reason === 'nightly' || reason === 'catchup')) {
        triggerJsonDownload(filename, jsonString);
    }

    cfg.lastBackupDate = dateStr;
    cfg.lastBackupAt = new Date().toISOString();
    cfg.lastActiveDate = getLocalDateStr();
    saveAutoBackupConfig(cfg);

    syncAutoBackupUI();
    renderAutoBackupHistory();
    console.log(`💾 Respaldo automático (${reason}) guardado para ${dateStr}: ${record.productsCount} productos, ${record.salesCount} ventas.`);
    return true;
}

async function checkMissedDailyAutoBackup() {
    if (!hasSubstantialStateData(state)) return;
    const cfg = getAutoBackupConfig();
    if (!cfg.enabled) return;

    const today = getLocalDateStr();
    if (cfg.lastActiveDate && cfg.lastActiveDate < today && cfg.lastBackupDate !== cfg.lastActiveDate) {
        await runDailyAutoBackup('catchup', true, cfg.lastActiveDate);
    } else if (!cfg.lastBackupDate) {
        await runDailyAutoBackup('initial', true, today);
    } else {
        cfg.lastActiveDate = today;
        saveAutoBackupConfig(cfg);
    }
    await checkNightlyAutoBackupTick();
}

async function checkNightlyAutoBackupTick() {
    if (!hasSubstantialStateData(state)) return;
    const cfg = getAutoBackupConfig();
    if (!cfg.enabled) return;

    const today = getLocalDateStr();
    const nowHHMM = getLocalTimeHHMM();
    const targetHour = cfg.hour || '21:00';

    if (nowHHMM >= targetHour && cfg.lastBackupDate !== today) {
        await runDailyAutoBackup('nightly', false, today);
    }
}

function syncAutoBackupUI() {
    const cfg = getAutoBackupConfig();
    const enabledEl = document.getElementById('autobackup-enabled');
    const timeEl = document.getElementById('autobackup-time');
    const autoDlEl = document.getElementById('autobackup-autodownload');
    const badgeEl = document.getElementById('autobackup-status-badge');
    const lastRunEl = document.getElementById('autobackup-last-run');
    const dirLabelEl = document.getElementById('autobackup-dir-label');

    if (enabledEl) enabledEl.checked = cfg.enabled !== false;
    if (timeEl) timeEl.value = cfg.hour || '21:00';
    if (autoDlEl) autoDlEl.checked = !!cfg.autoDownload;

    if (badgeEl) {
        badgeEl.textContent = cfg.enabled ? `Activo (${cfg.hour || '21:00'} hs)` : 'Pausado';
        badgeEl.className = cfg.enabled ? 'badge badge-success' : 'badge badge-warning';
    }
    if (dirLabelEl) {
        dirLabelEl.textContent = cfg.dirName
            ? `Carpeta seleccionada: "${cfg.dirName}" (más historial interno)`
            : 'Guardando en historial interno del sistema (y servidor local si está activo)';
    }
    if (lastRunEl) {
        if (cfg.lastBackupAt) {
            const dt = new Date(cfg.lastBackupAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
            lastRunEl.textContent = `Último respaldo automático: ${cfg.lastBackupDate} (${dt})`;
        } else {
            lastRunEl.textContent = 'Último respaldo automático: Sin registros todavía';
        }
    }
}

async function renderAutoBackupHistory() {
    const tbody = document.getElementById('autobackup-history-body');
    if (!tbody) return;

    let rows = [];
    try {
        rows = await idbGetAllBackupsForStore(getStorageKey());
    } catch (e) {
        rows = [];
    }

    let serverBackups = [];
    if (window.location.protocol !== 'file:') {
        try {
            const res = await fetch('/api/backups');
            if (res.ok) {
                const data = await res.json();
                serverBackups = (data && data.backups) ? data.backups : [];
            }
        } catch (e) { }
    }

    if (rows.length === 0 && serverBackups.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted">Aún no hay respaldos automáticos guardados en este equipo.</td></tr>';
        return;
    }

    const reasonLabels = {
        nightly: 'Nocturno automático',
        cierre: 'Cierre de Caja',
        manual: 'Manual',
        catchup: 'Recuperación diaria',
        initial: 'Inicial',
        pre_reset: 'Previo a reinicio',
        pre_import: 'Previo a importación'
    };

    let html = '';
    rows.slice(0, 15).forEach(b => {
        const dt = b.createdAt ? new Date(b.createdAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : b.date;
        html += `
            <tr>
                <td><strong>${b.date}</strong><br><span class="text-muted small">${dt}</span></td>
                <td><span class="badge badge-primary">${reasonLabels[b.reason] || b.reason || 'Automático'}</span></td>
                <td>${b.productsCount || 0}</td>
                <td>${b.salesCount || 0}</td>
                <td class="text-center">
                    <button type="button" class="btn btn-secondary btn-small" onclick="downloadAutoBackupById('${b.id}')" title="Descargar JSON"><i data-lucide="download"></i></button>
                    <button type="button" class="btn btn-primary btn-small" onclick="restoreAutoBackupById('${b.id}')" title="Restaurar este respaldo" style="margin-left: 4px;"><i data-lucide="rotate-ccw"></i></button>
                </td>
            </tr>
        `;
    });

    serverBackups.slice(0, 10).forEach(sb => {
        const alreadyListed = rows.some(r => `dhmotopartes_backup_${r.date}.json` === sb.filename);
        if (alreadyListed) return;
        const sizeKB = (sb.size / 1024).toFixed(0);
        html += `
            <tr>
                <td><strong>${sb.filename.replace('dhmotopartes_backup_', '').replace('.json', '')}</strong><br><span class="text-muted small">${sizeKB} KB (Servidor Local)</span></td>
                <td><span class="badge badge-secondary">Disco Local</span></td>
                <td>-</td>
                <td>-</td>
                <td class="text-center">
                    <button type="button" class="btn btn-secondary btn-small" onclick="downloadServerBackup('${sb.filename}')" title="Descargar JSON"><i data-lucide="download"></i></button>
                    <button type="button" class="btn btn-primary btn-small" onclick="restoreServerBackup('${sb.filename}')" title="Restaurar" style="margin-left: 4px;"><i data-lucide="rotate-ccw"></i></button>
                </td>
            </tr>
        `;
    });

    tbody.innerHTML = html;
    if (window.lucide) lucide.createIcons();
}

window.downloadAutoBackupById = async function (id) {
    try {
        const rec = await idbGetRecord('backups', id);
        if (!rec || !rec.state) return alert('No se encontró el respaldo seleccionado.');
        triggerJsonDownload(`dhmotopartes_backup_${rec.date}.json`, JSON.stringify(rec.state, null, 2));
        playScanSound('success');
    } catch (e) {
        alert('Error al descargar respaldo: ' + e.message);
    }
};

window.restoreAutoBackupById = async function (id) {
    try {
        const rec = await idbGetRecord('backups', id);
        if (!rec || !rec.state) return alert('No se encontró el respaldo seleccionado.');
        if (!confirm(`¿Restaurar el respaldo del ${rec.date} (${rec.productsCount} productos, ${rec.salesCount} ventas)? Se guardará una copia de seguridad del estado actual antes de restaurar.`)) {
            return;
        }
        await runDailyAutoBackup('pre_import', true);
        const prevVersion = state && state.version ? state.version : 0;
        state = ensureStateProperties(rec.state);
        if (prevVersion > (state.version || 0)) {
            state.version = prevVersion;
        }
        await saveDatabase();
        syncSettingsInputs();
        renderApp();
        playScanSound('success');
        alert(`Respaldo del ${rec.date} restaurado con éxito.`);
    } catch (e) {
        alert('Error al restaurar respaldo: ' + e.message);
    }
};

window.downloadServerBackup = async function (filename) {
    try {
        const res = await fetch(`/api/backups/${encodeURIComponent(filename)}`);
        if (!res.ok) throw new Error('No disponible');
        const text = await res.text();
        triggerJsonDownload(filename, text);
    } catch (e) {
        alert('Error descargando respaldo del servidor local: ' + e.message);
    }
};

window.restoreServerBackup = async function (filename) {
    try {
        const res = await fetch(`/api/backups/${encodeURIComponent(filename)}`);
        if (!res.ok) throw new Error('No disponible');
        const parsed = await res.json();
        if (!confirm(`¿Restaurar el archivo ${filename} del servidor local?`)) return;
        await runDailyAutoBackup('pre_import', true);
        const prevVersion = state && state.version ? state.version : 0;
        state = ensureStateProperties(parsed);
        if (prevVersion > (state.version || 0)) {
            state.version = prevVersion;
        }
        await saveDatabase();
        syncSettingsInputs();
        renderApp();
        playScanSound('success');
        alert(`Archivo ${filename} restaurado con éxito.`);
    } catch (e) {
        alert('Error restaurando respaldo: ' + e.message);
    }
};

function setupAutoBackupListeners() {
    const enabledEl = document.getElementById('autobackup-enabled');
    const timeEl = document.getElementById('autobackup-time');
    const autoDlEl = document.getElementById('autobackup-autodownload');
    const nowBtn = document.getElementById('autobackup-now-btn');
    const pickDirBtn = document.getElementById('autobackup-pick-dir-btn');

    if (enabledEl) {
        enabledEl.addEventListener('change', () => {
            const cfg = getAutoBackupConfig();
            cfg.enabled = enabledEl.checked;
            saveAutoBackupConfig(cfg);
            syncAutoBackupUI();
        });
    }
    if (timeEl) {
        timeEl.addEventListener('change', () => {
            const cfg = getAutoBackupConfig();
            cfg.hour = timeEl.value || '21:00';
            saveAutoBackupConfig(cfg);
            syncAutoBackupUI();
        });
    }
    if (autoDlEl) {
        autoDlEl.addEventListener('change', () => {
            const cfg = getAutoBackupConfig();
            cfg.autoDownload = autoDlEl.checked;
            saveAutoBackupConfig(cfg);
        });
    }
    if (nowBtn) {
        nowBtn.addEventListener('click', async () => {
            const ok = await runDailyAutoBackup('manual', true);
            if (ok) {
                playScanSound('success');
                alert('Respaldo manual guardado correctamente en el historial y en disco.');
            } else {
                alert('No hay datos cargados para respaldar en este momento.');
            }
        });
    }
    if (pickDirBtn) {
        pickDirBtn.addEventListener('click', async () => {
            if (typeof window.showDirectoryPicker !== 'function') {
                alert('Tu navegador no permite elegir carpeta directa. Usa el servidor local o activa la descarga automática.');
                return;
            }
            try {
                const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
                await idbPutRecord('handles', { id: `dir_${getStorageKey()}`, handle });
                const cfg = getAutoBackupConfig();
                cfg.dirName = handle.name || 'Carpeta elegida';
                saveAutoBackupConfig(cfg);
                syncAutoBackupUI();
                await runDailyAutoBackup('manual', true);
                playScanSound('success');
            } catch (e) {
                if (e && e.name !== 'AbortError') {
                    alert('No se pudo seleccionar la carpeta: ' + e.message);
                }
            }
        });
    }

    syncAutoBackupUI();
    renderAutoBackupHistory();
}

function initAutoBackupSystem() {
    syncAutoBackupUI();
    renderAutoBackupHistory();
    if (autoBackupIntervalId) clearInterval(autoBackupIntervalId);
    autoBackupIntervalId = setInterval(() => {
        checkNightlyAutoBackupTick();
    }, 60 * 1000);
}

/* ==========================================================================
   ACTUALIZACIÓN AUTOMÁTICA DEL EJECUTABLE
   El servidor local (DHMotopartes-Server.exe) revisa version.json en GitHub.
   Si hay una versión nueva, aquí se ofrece instalarla con un clic.
   En la web (Vercel) /api/update no existe y esto no hace nada.
   ========================================================================== */
async function checkExeUpdateBanner() {
    let st;
    try {
        const res = await fetch('/api/update', { cache: 'no-store' });
        if (!res.ok) return;
        st = await res.json();
    } catch (e) {
        return;
    }
    if (!st || !st.executable || !st.available || st.applying) return;
    if (document.getElementById('exe-update-banner')) return;

    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const bar = document.createElement('div');
    bar.id = 'exe-update-banner';
    bar.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:99999;max-width:min(420px,calc(100vw - 32px));' +
        'background:var(--bg-surface,#1e1e2a);color:var(--text-main,#fff);border:1px solid var(--primary,#8b5cf6);' +
        'border-radius:12px;padding:14px 16px;box-shadow:0 12px 32px rgba(0,0,0,.4);font-size:13.5px;line-height:1.45;';
    bar.innerHTML = `
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start;">
            <div>
                <strong>Nueva versión del sistema: ${esc(st.latest)}</strong>
                <div style="opacity:.8;font-size:12.5px;">Tenés la ${esc(st.current)}. ${esc(st.notes)}</div>
            </div>
            <button type="button" id="exe-update-later" title="Más tarde" style="background:none;border:none;color:inherit;font-size:18px;cursor:pointer;line-height:1;">×</button>
        </div>
        <div id="exe-update-msg" style="margin-top:8px;font-size:12.5px;opacity:.85;">Tus productos, ventas y respaldos no se modifican.</div>
        <button type="button" id="exe-update-apply" class="btn btn-primary" style="margin-top:10px;width:100%;">Actualizar ahora</button>`;
    document.body.appendChild(bar);

    document.getElementById('exe-update-later').onclick = () => bar.remove();
    document.getElementById('exe-update-apply').onclick = async () => {
        const btn = document.getElementById('exe-update-apply');
        const msg = document.getElementById('exe-update-msg');
        btn.disabled = true;
        btn.textContent = 'Descargando y verificando...';
        msg.textContent = 'No cierres esta ventana. El sistema se reinicia solo en unos segundos.';
        try {
            const res = await fetch('/api/update/apply', { method: 'POST' });
            const out = await res.json().catch(() => ({}));
            if (!res.ok || !out.ok) throw new Error(out.error || `HTTP ${res.status}`);
        } catch (err) {
            btn.disabled = false;
            btn.textContent = 'Reintentar';
            msg.textContent = 'No se pudo actualizar: ' + (err.message || err);
            return;
        }
        btn.textContent = 'Reiniciando...';
        // Esperar a que el servidor nuevo responda con la versión nueva y recargar
        const target = st.latest;
        const started = Date.now();
        const poll = async () => {
            try {
                const r = await fetch('/api/info', { cache: 'no-store' });
                const info = await r.json();
                if (info && info.version === target) { location.reload(); return; }
            } catch (e) { /* el servidor todavía está reiniciando */ }
            if (Date.now() - started > 90000) {
                msg.textContent = 'La actualización se instaló. Si el sistema no vuelve solo, cerralo y abrilo de nuevo.';
                return;
            }
            setTimeout(poll, 2000);
        };
        setTimeout(poll, 2500);
    };
}

window.addEventListener('load', () => {
    setTimeout(checkExeUpdateBanner, 5000);
    setInterval(checkExeUpdateBanner, 30 * 60 * 1000);
});
