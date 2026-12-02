#!/usr/bin/env node
/**
 * Prepara una versión nueva del ejecutable para que los clientes la reciban
 * con la actualización automática.
 *
 * Uso:
 *   npm run publicar -- 2026.12.15 "Talles en la carga con IA"
 *
 * Pasos:
 *   1. Pone la versión en package.json y actualiza los ?v= de index.html.
 *   2. Corre las pruebas automáticas (si fallan, se detiene).
 *   3. Arma DHMotopartes-Server.exe.
 *   4. Lo firma digitalmente SI hay certificado configurado (ver abajo).
 *   5. Lo abre en una carpeta temporal y verifica que arranque con la versión nueva.
 *   6. Escribe version.json (versión + link de descarga + SHA-256) y el zip para WhatsApp.
 *
 * Firma digital (opcional, para que Windows no muestre "Windows protegió tu PC"):
 *   SIGN_PFX=ruta\certificado.pfx  SIGN_PFX_PASSWORD=...      (certificado en archivo)
 *   SIGN_THUMBPRINT=huella                                     (certificado instalado en Windows)
 *   SIGNTOOL=ruta\signtool.exe  (opcional; si no, se busca en el Windows SDK)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { execFileSync, spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const REPO = 'Pancho1998-sys/dhmotopartes';
const EXE = path.join(ROOT, 'DHMotopartes-Server.exe');

const version = process.argv[2];
const notes = process.argv.slice(3).join(' ').trim();
if (!/^\d{4}\.\d{1,2}\.\d{1,2}(\.\d+)?$/.test(version || '')) {
    console.error('Uso: npm run publicar -- AAAA.MM.DD "Novedades"   (ej: 2026.12.15)');
    process.exit(1);
}

const step = (msg) => console.log(`\n▶ ${msg}`);
// En Windows, npx es un .cmd y necesita shell; node no (así los argumentos van sin concatenar)
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' && cmd === 'npx', ...opts });

// 1. Versión
step(`Versión ${version}`);
const pkgPath = path.join(ROOT, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
pkg.version = version;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
run('node', ['scripts/actualizar-versiones.js']);

// 2. Pruebas
step('Pruebas automáticas');
run('node', ['tests/run.js']);

// 3. Ejecutable
step('Armando el ejecutable');
run('npx', ['--yes', '@yao-pkg/pkg', '.', '--targets', 'node22-win-x64', '--output', 'DHMotopartes-Server.exe']);

// 4. Firma digital (opcional)
function findSigntool() {
    if (process.env.SIGNTOOL && fs.existsSync(process.env.SIGNTOOL)) return process.env.SIGNTOOL;
    const kits = 'C:/Program Files (x86)/Windows Kits/10/bin';
    if (!fs.existsSync(kits)) return null;
    const versions = fs.readdirSync(kits).filter(v => /^10\./.test(v)).sort().reverse();
    for (const v of versions) {
        const p = path.join(kits, v, 'x64', 'signtool.exe');
        if (fs.existsSync(p)) return p;
    }
    return null;
}
const wantsSign = process.env.SIGN_PFX || process.env.SIGN_THUMBPRINT;
let signed = false;
if (wantsSign) {
    step('Firmando el ejecutable');
    const signtool = findSigntool();
    if (!signtool) {
        console.error('No se encontró signtool.exe (instalá el Windows SDK o definí SIGNTOOL).');
        process.exit(1);
    }
    const args = ['sign', '/fd', 'SHA256', '/tr', 'http://timestamp.digicert.com', '/td', 'SHA256'];
    if (process.env.SIGN_PFX) args.push('/f', process.env.SIGN_PFX, '/p', process.env.SIGN_PFX_PASSWORD || '');
    else args.push('/sha1', process.env.SIGN_THUMBPRINT);
    args.push('/d', 'DHMotopartes', EXE);
    execFileSync(signtool, args, { stdio: 'inherit' });
    signed = true;
} else {
    console.log('\n(Sin certificado configurado: el .exe NO se firma. Windows mostrará "Windows protegió tu PC".)');
}

// 5. Prueba real del ejecutable
step('Probando que el ejecutable arranque');
// Puerto aparte: así la prueba no choca con un sistema abierto en el 8000
const TEST_PORT = 18000;
async function smokeTest() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhm-exe-'));
    const exeCopy = path.join(dir, 'DHMotopartes-Server.exe');
    fs.copyFileSync(EXE, exeCopy);
    const child = spawn(exeCopy, [], {
        cwd: dir, stdio: 'ignore',
        env: { ...process.env, DHM_NO_BROWSER: '1', DHM_DISABLE_UPDATES: '1', DHM_PORT: String(TEST_PORT) }
    });
    const get = (p) => new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port: TEST_PORT, path: p }, (res) => {
            let b = ''; res.on('data', c => b += c); res.on('end', () => resolve({ code: res.statusCode, body: b }));
        }).on('error', reject);
    });
    try {
        let info = null;
        for (let i = 0; i < 30 && !info; i++) {
            await new Promise(r => setTimeout(r, 500));
            try { info = JSON.parse((await get('/api/info')).body); } catch (e) { /* todavía arrancando */ }
        }
        if (!info) throw new Error(`El ejecutable no respondió en el puerto de prueba ${TEST_PORT}.`);
        if (info.version !== version) throw new Error(`El ejecutable informa la versión ${info.version}, se esperaba ${version}.`);
        const page = await get('/');
        if (page.code !== 200 || !page.body.includes('js/01-nucleo.js?v=')) throw new Error('El ejecutable no sirve la página principal.');
        console.log(`  ✓ Arranca y responde con la versión ${info.version}`);
    } finally {
        child.kill();
        await new Promise(r => setTimeout(r, 800));
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* temporal */ }
    }
}

smokeTest().then(() => {
    // 6. version.json + zip
    step('Generando version.json');
    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(EXE)).digest('hex');
    const tag = `v${version}`;
    const manifest = {
        version,
        url: `https://github.com/${REPO}/releases/download/${tag}/DHMotopartes-Server.exe`,
        sha256,
        notes,
        signed,
        publishedAt: new Date().toISOString()
    };
    fs.writeFileSync(path.join(ROOT, 'version.json'), JSON.stringify(manifest, null, 2) + '\n');
    fs.copyFileSync(EXE, path.join(ROOT, 'DHMotopartes.exe'));

    const zip = path.join(ROOT, `DHMotopartes-Server-${version}.zip`);
    try { fs.unlinkSync(zip); } catch (e) { /* no existía */ }
    if (process.platform === 'win32') {
        execFileSync('powershell', ['-NoProfile', '-Command',
            `Compress-Archive -Path '${EXE}' -DestinationPath '${zip}' -CompressionLevel Optimal`], { stdio: 'inherit' });
    }

    console.log(`
✅ Versión ${version} lista.  SHA-256: ${sha256}

Para que les llegue a los clientes (en este orden):
  1. En GitHub: https://github.com/${REPO}/releases/new
     - Tag: ${tag}
     - Adjuntá el archivo: DHMotopartes-Server.exe
     - Publicá el release.
  2. Recién después, subí version.json:
       git add package.json index.html version.json
       git commit -m "Version ${version}"
       git push
  Los sistemas abiertos lo detectan en hasta 6 horas (o al reiniciarse) y muestran "Actualizar ahora".
  Para clientes sin actualizar: ${path.basename(zip)} (para mandar por WhatsApp).
`);
}).catch(err => {
    console.error('\n❌ ' + err.message);
    process.exit(1);
});
