/**
 * Mini framework de pruebas que corre DENTRO de la página del sistema.
 * Cada archivo *.test.js llama a:  defineTests(async (t) => { ... })
 *
 *   t.ok(condicion, 'descripción', detalle?)
 *   t.eq(actual, esperado, 'descripción')
 *   t.wait(ms)
 *   t.alerts        -> mensajes de alert() capturados
 *   t.resetState()  -> deja el sistema vacío y en Modo Local
 */
(function () {
    const results = [];
    const jsErrors = [];
    const alerts = [];

    window.addEventListener('error', (e) => jsErrors.push(`${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno})`));
    window.addEventListener('unhandledrejection', (e) => jsErrors.push('Promesa rechazada: ' + (e.reason && e.reason.message || e.reason)));
    window.alert = (m) => alerts.push(String(m));
    window.confirm = () => true;
    window.prompt = () => null;
    window.open = () => null;

    const t = {
        alerts,
        jsErrors,
        ok(cond, name, detail) {
            results.push({ name, ok: !!cond, detail: cond ? '' : (detail !== undefined ? String(detail) : '') });
        },
        eq(actual, expected, name) {
            const a = JSON.stringify(actual);
            const e = JSON.stringify(expected);
            results.push({ name, ok: a === e, detail: a === e ? '' : `esperado ${e}, obtenido ${a}` });
        },
        wait(ms) { return new Promise(r => setTimeout(r, ms)); },
        lastAlert() { return alerts[alerts.length - 1] || ''; },
        resetState() {
            state.products = [];
            state.sales = [];
            state.customers = [];
            state.cart = [];
            state.cashMovements = state.cashMovements || [];
            if (typeof renderCart === 'function') renderCart();
        }
    };

    function finish() {
        const pre = document.createElement('pre');
        pre.id = '__test-results';
        pre.textContent = JSON.stringify({ results, jsErrors });
        document.body.appendChild(pre);
    }

    window.defineTests = function (fn) {
        // Esperar a que el sistema termine de iniciar
        setTimeout(async () => {
            try {
                await fn(t);
            } catch (e) {
                results.push({ name: 'La prueba lanzó una excepción', ok: false, detail: e && e.stack || String(e) });
            }
            finish();
        }, 2500);
    };
})();
