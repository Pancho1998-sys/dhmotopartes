// Reglas de ARCA: qué factura corresponde (A, B o C) y qué datos del receptor se exigen
defineTests(async (t) => {
    const R = window.ReglasFiscales;
    t.ok(!!R, 'Las reglas fiscales están cargadas');

    // CUIT
    t.ok(R.validarCuit('20-30123456-3'), 'CUIT válido (con guiones)');
    t.ok(R.validarCuit('30712345671'), 'CUIT de empresa válido');
    t.ok(!R.validarCuit('20301234564'), 'CUIT con dígito verificador incorrecto: inválido');
    t.ok(!R.validarCuit('2030123456'), 'CUIT de 10 dígitos: inválido');

    const CF = { condIva: 5, docTipo: 99, docNro: '' };
    const RI = { condIva: 1, docTipo: 80, docNro: '30712345671', nombre: 'Taller SRL' };
    const MONO = { condIva: 6, docTipo: 80, docNro: '20301234563', nombre: 'Juan Pérez' };
    const EXENTO = { condIva: 4, docTipo: 80, docNro: '27123456780' };
    const d = (emisorCond, receptor, letra = 'auto', total = 1000, umbralCF) =>
        R.determinarComprobante({ emisorCond, receptor, letra, total, umbralCF });

    // Emisor Responsable Inscripto
    let r = d('RI', CF);
    t.eq([r.ok, r.letra, r.cbteTipo, r.ncTipo], [true, 'B', 6, 8], 'RI a consumidor final: Factura B (NC 8)');
    r = d('RI', RI);
    t.eq([r.ok, r.letra, r.cbteTipo, r.docTipo, r.docNro], [true, 'A', 1, 80, 30712345671], 'RI a Responsable Inscripto: Factura A con CUIT');
    r = d('RI', MONO);
    t.eq([r.ok, r.letra], [true, 'A'], 'RI a Monotributista: Factura A');
    r = d('RI', EXENTO);
    t.eq([r.ok, r.letra], [true, 'B'], 'RI a Exento: Factura B');

    r = d('RI', CF, 'A');
    t.ok(!r.ok && /corresponde Factura B/.test(r.errores.join(' ')), 'Pedir Factura A para consumidor final: se rechaza y explica', r.errores);
    r = d('RI', RI, 'B');
    t.ok(!r.ok, 'Pedir Factura B para un Responsable Inscripto: se rechaza');
    r = d('RI', CF, 'C');
    t.ok(!r.ok && /A o B/.test(r.errores.join(' ')), 'Un RI no puede emitir Factura C');
    r = d('RI', { condIva: 1, docTipo: 96, docNro: '30123456' });
    t.ok(!r.ok && /CUIT/.test(r.errores.join(' ')), 'Factura A con DNI en vez de CUIT: se rechaza');
    r = d('RI', { condIva: 1, docTipo: 80, docNro: '20301234564' });
    t.ok(!r.ok && /no es válido/.test(r.errores.join(' ')), 'Factura A con CUIT inválido: se rechaza');

    // Emisor Monotributista / Exento
    r = d('MT', CF);
    t.eq([r.ok, r.letra, r.cbteTipo, r.ncTipo], [true, 'C', 11, 13], 'Monotributista a consumidor final: Factura C (NC 13)');
    r = d('MT', RI);
    t.eq([r.ok, r.letra], [true, 'C'], 'Monotributista a Responsable Inscripto: Factura C');
    r = d('EX', MONO);
    t.eq([r.ok, r.letra], [true, 'C'], 'Exento: Factura C');
    r = d('MT', CF, 'A');
    t.ok(!r.ok && /solo emite Factura C/.test(r.errores.join(' ')), 'Un Monotributista no puede emitir Factura A');

    // Consumidor final y monto límite
    r = d('RI', CF, 'auto', 500000, 1000000);
    t.ok(r.ok, 'Consumidor final sin documento por debajo del límite: permitido');
    r = d('RI', CF, 'auto', 1000000, 1000000);
    t.ok(!r.ok && /identificar al comprador/.test(r.errores.join(' ')), 'Consumidor final sin documento desde el límite: se exige documento');
    r = d('RI', { condIva: 5, docTipo: 96, docNro: '30123456' }, 'auto', 1000000, 1000000);
    t.eq([r.ok, r.letra, r.docTipo, r.docNro], [true, 'B', 96, 30123456], 'Consumidor final con DNI desde el límite: permitido');
    r = d('RI', CF, 'auto', 9000000);
    t.ok(r.ok, 'Sin límite configurado se usa el valor por defecto');
    r = d('RI', { condIva: 4, docTipo: 99 });
    t.ok(!r.ok && /documento/.test(r.errores.join(' ')), 'Exento sin documento: se rechaza');
    r = d('RI', { condIva: 5, docTipo: 96, docNro: '12' });
    t.ok(!r.ok && /DNI/.test(r.errores.join(' ')), 'DNI demasiado corto: se rechaza');

    // Datos de la tienda incompletos y total
    r = d(undefined, CF);
    t.ok(!r.ok && /condición de IVA de la tienda/.test(r.errores.join(' ')), 'Tienda sin condición de IVA: se avisa');
    r = d('RI', CF, 'auto', 0);
    t.ok(!r.ok, 'Total cero: se rechaza');

    // Receptor desde un cliente registrado
    t.eq(R.receptorDesdeCliente({ name: 'Taller SRL', dni: '30-71234567-1', doc_tipo: 80, cond_iva_receptor: 1 }),
        { condIva: 1, docTipo: 80, docNro: '30712345671', nombre: 'Taller SRL' }, 'Cliente registrado con CUIT');
    t.eq(R.receptorDesdeCliente({ name: 'Ana', dni: '', doc_tipo: 96, cond_iva_receptor: 5 }).docTipo, 99, 'Cliente sin documento: sin identificar');
    t.eq(R.receptorDesdeCliente(null), { condIva: 5, docTipo: 99, docNro: '', nombre: '' }, 'Sin cliente: consumidor final anónimo');

    // La emisión (simulada) usa las reglas
    t.resetState();
    state.customers.push({ id: 'c_ri', name: 'Taller SRL', dni: '30712345671', doc_tipo: 80, cond_iva_receptor: 1 });
    state.customers.push({ id: 'c_mono', name: 'Juan', dni: '20301234563', doc_tipo: 80, cond_iva_receptor: 6 });
    const mock = new MockFacturador();
    const cfg = { cuit: '20301234563', pos_number: 3, iva_condition: 'RI' };
    let res = await mock.emitirComprobante({ total: 1210, customerId: 'c_ri' }, cfg);
    t.eq([res.success, res.letra, res.cbteTipo], [true, 'A', 1], 'Emisión: cliente RI recibe Factura A');
    res = await mock.emitirComprobante({ total: 1210, customerId: 'c_mono' }, cfg);
    t.eq([res.success, res.letra], [true, 'A'], 'Emisión: cliente Monotributista recibe Factura A (antes salía B)');
    res = await mock.emitirComprobante({ total: 1210 }, cfg);
    t.eq([res.success, res.letra, res.receptor.nombre], [true, 'B', 'Consumidor Final'], 'Emisión: venta sin cliente, Factura B a Consumidor Final');
    res = await mock.emitirComprobante({ total: 1210, letraSolicitada: 'A' }, cfg);
    t.ok(!res.success && /Factura B/.test(res.error), 'Emisión: Factura A pedida sin cliente RI se rechaza antes de llamar a ARCA', res.error);
    res = await mock.emitirComprobante({ total: 1210, customerId: 'c_ri' }, { ...cfg, iva_condition: 'MT' });
    t.eq([res.success, res.letra, res.cbteTipo], [true, 'C', 11], 'Emisión: tienda monotributista, siempre Factura C');
});
