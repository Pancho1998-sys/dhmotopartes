// Datos fiscales del cliente: todas las condiciones de ARCA y validación al guardar
defineTests(async (t) => {
    t.resetState();
    const ivaSel = document.getElementById('cust-iva-condition');
    const docSel = document.getElementById('cust-doc-tipo');
    t.eq(ivaSel.options.length, 11, 'El formulario ofrece las 11 condiciones de IVA de ARCA');
    t.ok([...docSel.options].some(o => o.value === '86') && [...docSel.options].some(o => o.value === '94'), 'Incluye CUIL y Pasaporte');

    function nuevo(nombre, docTipo, nro, condIva) {
        document.getElementById('pos-add-customer-btn').click();
        document.getElementById('cust-first-name').value = nombre;
        document.getElementById('cust-last-name').value = 'Prueba';
        docSel.value = String(docTipo);
        docSel.dispatchEvent(new Event('change'));
        document.getElementById('cust-dni').value = nro;
        ivaSel.value = String(condIva);
        const antes = state.customers.length;
        t.alerts.length = 0;
        saveCustomer({ preventDefault() {} });
        closeModal('modal-customer', false);
        return state.customers.length > antes;
    }

    t.ok(!nuevo('CuitMal', 80, '20301234564', 1), 'CUIT con dígito verificador incorrecto: no se guarda');
    t.ok(/no es válido/.test(t.lastAlert()), 'Avisa que el CUIT no es válido', t.lastAlert());
    t.ok(!nuevo('RIconDNI', 96, '30123456', 1), 'Responsable Inscripto con DNI: no se guarda');
    t.ok(/CUIT/.test(t.lastAlert()), 'Avisa que necesita CUIT', t.lastAlert());
    t.ok(!nuevo('ExentoSinDoc', 99, '', 4), 'Exento sin documento: no se guarda');
    t.ok(nuevo('Taller', 80, '30-71234567-1', 1), 'Responsable Inscripto con CUIT válido: se guarda');
    t.ok(nuevo('Mono', 80, '20301234563', 6), 'Monotributista con CUIT válido: se guarda');
    t.ok(nuevo('Ana', 96, '30123456', 5), 'Consumidor final con DNI: se guarda');
    t.ok(nuevo('Anonimo', 99, '', 5), 'Consumidor final sin documento: se guarda');
    t.ok(nuevo('NoCat', 80, '27123456780', 7), 'Sujeto No Categorizado con CUIT: se guarda');

    const taller = state.customers.find(c => c.firstName === 'Taller');
    t.eq([taller.doc_tipo, taller.cond_iva_receptor], [80, 1], 'Se guardan tipo de documento y condición de IVA');

    window.location.hash = '#clientes';
    await t.wait(300);
    const tabla = document.querySelector('#customers-table-body') || document.body;
    t.ok(/Sujeto No Categorizado/.test(tabla.textContent), 'La lista de clientes muestra la condición con el nombre de ARCA');
    t.eq(t.jsErrors, [], 'Sin errores de JavaScript');
});
