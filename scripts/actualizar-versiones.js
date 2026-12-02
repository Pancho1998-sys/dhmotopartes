#!/usr/bin/env node
/**
 * Actualiza automáticamente el "?v=..." de los .js y .css locales en index.html
 * usando un hash del contenido de cada archivo. Si un archivo cambia, cambia su
 * versión y los navegadores descargan la nueva; si no cambia, la versión queda igual.
 *
 * Uso:  node scripts/actualizar-versiones.js          (actualiza index.html)
 *       node scripts/actualizar-versiones.js --check  (solo verifica; sale con error si falta actualizar)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const INDEX = path.join(ROOT, 'index.html');
const checkOnly = process.argv.includes('--check');

const original = fs.readFileSync(INDEX, 'utf8');
const missing = [];
const changed = [];

// src="archivo.js" / href="archivo.css" (con o sin ?v=...), solo archivos locales
const updated = original.replace(/\b(src|href)="([^"?#:]+\.(?:js|css))(\?v=[^"]*)?"/g, (match, attr, file, oldQuery) => {
    if (/^(https?:)?\/\//i.test(file)) return match;
    const abs = path.join(ROOT, file);
    if (!fs.existsSync(abs)) {
        missing.push(file);
        return match;
    }
    const hash = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex').slice(0, 10);
    const newQuery = `?v=${hash}`;
    if (oldQuery !== newQuery) changed.push(`${file}: ${oldQuery || '(sin versión)'} -> ${newQuery}`);
    return `${attr}="${file}${newQuery}"`;
});

if (missing.length) {
    console.error('Archivos referenciados en index.html que no existen:\n  ' + missing.join('\n  '));
    process.exit(1);
}

if (changed.length === 0) {
    console.log('Versiones al día: no hay cambios.');
    process.exit(0);
}

if (checkOnly) {
    console.error('Faltan actualizar versiones en index.html:\n  ' + changed.join('\n  '));
    console.error('Ejecutá: npm run versiones');
    process.exit(1);
}

fs.writeFileSync(INDEX, updated);
console.log('Versiones actualizadas:\n  ' + changed.join('\n  '));
