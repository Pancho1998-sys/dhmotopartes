/* ==========================================================================
   DHMotopartes - Actualización automática del ejecutable
   --------------------------------------------------------------------------
   1. Lee version.json del repositorio público (HTTPS).
   2. Si hay una versión más nueva, la ofrece en el sistema (banner).
   3. Al confirmar: descarga el .exe nuevo, VERIFICA su SHA-256 contra
      version.json, renombra el .exe actual a .old.exe (Windows lo permite
      aunque esté en uso), pone el nuevo en su lugar y reinicia.
   La base de datos (dhmotopartes_db.json) y los respaldos no se tocan.
   ========================================================================== */
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { spawn } = require('child_process');

const MANIFEST_URL = process.env.DHM_UPDATE_MANIFEST_URL ||
    'https://raw.githubusercontent.com/Pancho1998-sys/dhmotopartes/main/version.json';
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const MAX_REDIRECTS = 5;

let CURRENT_VERSION = '0.0.0';
try { CURRENT_VERSION = require('./package.json').version || CURRENT_VERSION; } catch (e) { /* sin package.json */ }

const status = {
    current: CURRENT_VERSION,
    latest: null,
    available: false,
    notes: '',
    checkedAt: null,
    error: null,
    applying: false
};
let manifest = null;

// Compara versiones tipo 2026.12.3 (numérico por partes)
function compareVersions(a, b) {
    const pa = String(a || '0').split(/[.\-]/).map(n => parseInt(n, 10) || 0);
    const pb = String(b || '0').split(/[.\-]/).map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const d = (pa[i] || 0) - (pb[i] || 0);
        if (d !== 0) return d > 0 ? 1 : -1;
    }
    return 0;
}

function httpsGet(url, redirects = 0) {
    return new Promise((resolve, reject) => {
        if (!/^https:\/\//i.test(url)) return reject(new Error('Solo se permiten descargas por HTTPS'));
        const req = https.get(url, { headers: { 'User-Agent': 'DHMotopartes-Updater' }, timeout: 30000 }, (res) => {
            if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
                res.resume();
                if (redirects >= MAX_REDIRECTS) return reject(new Error('Demasiadas redirecciones'));
                const next = new URL(res.headers.location, url).toString();
                return resolve(httpsGet(next, redirects + 1));
            }
            if (res.statusCode !== 200) {
                res.resume();
                return reject(new Error(`HTTP ${res.statusCode} al descargar ${url}`));
            }
            resolve(res);
        });
        req.on('timeout', () => req.destroy(new Error('Tiempo de espera agotado')));
        req.on('error', reject);
    });
}

async function fetchJson(url) {
    const res = await httpsGet(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now());
    const chunks = [];
    for await (const c of res) chunks.push(c);
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function checkForUpdate() {
    try {
        const m = await fetchJson(MANIFEST_URL);
        if (!m || !m.version || !m.url || !/^[a-f0-9]{64}$/i.test(m.sha256 || '')) {
            throw new Error('version.json incompleto (falta version, url o sha256)');
        }
        manifest = m;
        status.latest = m.version;
        status.notes = m.notes || '';
        status.available = compareVersions(m.version, CURRENT_VERSION) > 0;
        status.error = null;
    } catch (e) {
        status.error = e.message;
    }
    status.checkedAt = new Date().toISOString();
    return status;
}

async function downloadVerified(url, expectedSha, destPath) {
    const res = await httpsGet(url);
    const hash = crypto.createHash('sha256');
    const tmp = destPath + '.part';
    await new Promise((resolve, reject) => {
        const out = fs.createWriteStream(tmp);
        res.on('data', (c) => hash.update(c));
        res.on('error', reject);
        out.on('error', reject);
        out.on('finish', resolve);
        res.pipe(out);
    });
    const actual = hash.digest('hex');
    if (actual.toLowerCase() !== String(expectedSha).toLowerCase()) {
        try { fs.unlinkSync(tmp); } catch (e) { /* ignorar */ }
        throw new Error('La descarga no coincide con la firma SHA-256 publicada. Se canceló la actualización.');
    }
    fs.renameSync(tmp, destPath);
}

/**
 * Descarga, verifica e instala la nueva versión. Devuelve una función
 * restart() que el servidor llama después de cerrar el puerto.
 */
async function prepareUpdate() {
    if (!process.pkg) throw new Error('La actualización automática solo funciona en el ejecutable.');
    if (status.applying) throw new Error('Ya hay una actualización en curso.');
    if (!manifest || !status.available) await checkForUpdate();
    if (!manifest || !status.available) throw new Error('No hay una versión nueva disponible.');

    status.applying = true;
    try {
        const exePath = process.execPath;
        const dir = path.dirname(exePath);
        const base = path.basename(exePath, '.exe');
        const newPath = path.join(dir, `${base}.new.exe`);
        const oldPath = path.join(dir, `${base}.old.exe`);

        await downloadVerified(manifest.url, manifest.sha256, newPath);

        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
        fs.renameSync(exePath, oldPath);        // el .exe en uso se puede renombrar
        try {
            fs.renameSync(newPath, exePath);
        } catch (e) {
            fs.renameSync(oldPath, exePath);    // volver atrás si falla
            throw e;
        }

        return function restart() {
            const child = spawn(exePath, [], {
                cwd: dir,
                detached: true,
                stdio: 'ignore',
                env: { ...process.env, DHM_NO_BROWSER: '1' } // el navegador ya está abierto
            });
            child.unref();
        };
    } catch (e) {
        status.applying = false;
        throw e;
    }
}

// Borra el .old.exe que quedó de la actualización anterior
function cleanupOldExe() {
    if (!process.pkg) return;
    const exePath = process.execPath;
    const oldPath = path.join(path.dirname(exePath), `${path.basename(exePath, '.exe')}.old.exe`);
    setTimeout(() => {
        try { if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath); } catch (e) { /* sigue en uso: se borrará la próxima vez */ }
    }, 5000);
}

function startPeriodicChecks() {
    if (!process.pkg || process.env.DHM_DISABLE_UPDATES === '1') return;
    cleanupOldExe();
    checkForUpdate();
    setInterval(checkForUpdate, CHECK_EVERY_MS);
}

module.exports = { status, checkForUpdate, prepareUpdate, startPeriodicChecks, compareVersions, CURRENT_VERSION };
