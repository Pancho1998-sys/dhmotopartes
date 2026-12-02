#!/usr/bin/env node
/**
 * Pruebas automáticas del sistema (POS) en un navegador sin ventana.
 *
 * Uso: npm test            (todas las pruebas)
 *      npm test -- talles  (solo las pruebas cuyo archivo contenga "talles")
 *
 * Cómo funciona: copia la app a una carpeta temporal, desactiva Supabase (Modo
 * Local, sin tocar datos reales), inyecta tests/harness.js + el archivo de
 * prueba, abre la página con Edge/Chrome headless y lee los resultados.
 * No necesita instalar nada: usa el Edge o Chrome que ya tiene Windows.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const filter = process.argv.slice(2).find(a => !a.startsWith('-')) || '';

function findBrowser() {
    const candidates = [
        process.env.TEST_BROWSER,
        'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
        '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
    ].filter(Boolean);
    const found = candidates.find(p => fs.existsSync(p));
    if (!found) {
        console.error('No se encontró Edge ni Chrome. Definí TEST_BROWSER con la ruta del navegador.');
        process.exit(1);
    }
    return found;
}

function localAssets(indexHtml) {
    const files = new Set();
    const re = /\b(?:src|href)="([^"?#:]+\.(?:js|css))(?:\?[^"]*)?"/g;
    let m;
    while ((m = re.exec(indexHtml)) !== null) files.add(m[1]);
    return [...files];
}

function runOne(browser, testFile) {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dhm-test-'));
    try {
        const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
        for (const f of localAssets(indexHtml)) {
            const dest = path.join(work, f);
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.copyFileSync(path.join(ROOT, f), dest);
        }
        // Sin Supabase: el sistema arranca en Modo Local y nunca toca la nube real.
        fs.writeFileSync(path.join(work, 'supabase.min.js'), '/* desactivado en pruebas */');
        fs.copyFileSync(path.join(__dirname, 'harness.js'), path.join(work, '__harness.js'));
        fs.copyFileSync(testFile, path.join(work, '__test.js'));
        const injected = indexHtml
            .replace('<head>', '<head><script src="__harness.js"></script>')
            .replace('</body>', '<script src="__test.js"></script></body>');
        fs.writeFileSync(path.join(work, 'index.html'), injected);

        const profile = path.join(work, '__profile');
        const url = 'file:///' + path.join(work, 'index.html').replace(/\\/g, '/');
        const dom = execFileSync(browser, [
            '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
            `--user-data-dir=${profile}`, '--virtual-time-budget=30000', '--dump-dom', url
        ], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], timeout: 120000 });

        const m = dom.match(/<pre id="__test-results">([\s\S]*?)<\/pre>/);
        if (!m) return { file: testFile, results: [], fatal: 'La prueba no terminó (¿error de JavaScript al cargar?).' };
        const text = m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
        return { file: testFile, ...JSON.parse(text) };
    } finally {
        try { fs.rmSync(work, { recursive: true, force: true }); } catch (e) { /* carpeta temporal */ }
    }
}

const browser = findBrowser();
const testFiles = fs.readdirSync(__dirname)
    .filter(f => f.endsWith('.test.js') && f.includes(filter))
    .sort()
    .map(f => path.join(__dirname, f));

if (testFiles.length === 0) {
    console.error('No hay archivos de prueba que coincidan.');
    process.exit(1);
}

let passed = 0;
let failed = 0;
for (const file of testFiles) {
    const name = path.basename(file);
    let out;
    try {
        out = runOne(browser, file);
    } catch (e) {
        out = { results: [], fatal: e.message };
    }
    console.log(`\n▶ ${name}`);
    if (out.fatal) {
        console.log(`  ✗ ERROR: ${out.fatal}`);
        failed++;
        continue;
    }
    for (const r of out.results) {
        if (r.ok) { passed++; console.log(`  ✓ ${r.name}`); }
        else { failed++; console.log(`  ✗ ${r.name}\n      ${r.detail || ''}`); }
    }
    if (out.jsErrors && out.jsErrors.length) {
        failed++;
        console.log(`  ✗ Errores de JavaScript en la página:\n      ${out.jsErrors.join('\n      ')}`);
    }
}

console.log(`\n${failed === 0 ? '✅' : '❌'} ${passed} correctas, ${failed} con errores`);
process.exit(failed === 0 ? 0 : 1);
