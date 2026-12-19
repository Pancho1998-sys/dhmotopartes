/* ==========================================================================
   REGLAS FISCALES (ARCA / ex AFIP) — en un solo lugar
   --------------------------------------------------------------------------
   Qué comprobante corresponde (A, B o C), qué datos del receptor son
   obligatorios y los códigos de ARCA. No llama a ningún servicio: solo decide
   y valida, para que el cobro, el reintento y la nota de crédito usen
   exactamente las mismas reglas.

   Resumen de las reglas (WSFEv1, condición de IVA del receptor obligatoria):
   - Emisor Responsable Inscripto (RI):
       receptor RI, Monotributo, Monotributo Social o Monotributo Promovido -> Factura A
       cualquier otro (consumidor final, exento, no categorizado, exterior...) -> Factura B
   - Emisor Monotributista o Exento: siempre Factura C.
   - Factura A: el receptor se identifica con CUIT válido.
   - Consumidor final: puede ir sin documento solo por debajo del monto que fija
     ARCA (configurable en la tienda). Otras condiciones siempre llevan documento.
   ========================================================================== */
(function () {
    // Condición frente al IVA del receptor (FEParamGetCondicionIvaReceptor)
    const COND_IVA = [
        { id: 5, nombre: 'Consumidor Final', clases: ['B', 'C'] },
        { id: 1, nombre: 'IVA Responsable Inscripto', clases: ['A', 'C'] },
        { id: 6, nombre: 'Responsable Monotributo', clases: ['A', 'C'] },
        { id: 13, nombre: 'Monotributista Social', clases: ['A', 'C'] },
        { id: 16, nombre: 'Monotributo Trabajador Independiente Promovido', clases: ['A', 'C'] },
        { id: 4, nombre: 'IVA Sujeto Exento', clases: ['B', 'C'] },
        { id: 7, nombre: 'Sujeto No Categorizado', clases: ['B', 'C'] },
        { id: 8, nombre: 'Proveedor del Exterior', clases: ['B', 'C'] },
        { id: 9, nombre: 'Cliente del Exterior', clases: ['B', 'C'] },
        { id: 10, nombre: 'IVA Liberado - Ley N° 19.640', clases: ['B', 'C'] },
        { id: 15, nombre: 'IVA No Alcanzado', clases: ['B', 'C'] }
    ];

    // Tipos de documento (FEParamGetTiposDoc, los usados en mostrador)
    const DOC_TIPOS = [
        { id: 96, nombre: 'DNI' },
        { id: 80, nombre: 'CUIT' },
        { id: 86, nombre: 'CUIL' },
        { id: 87, nombre: 'CDI' },
        { id: 94, nombre: 'Pasaporte' },
        { id: 91, nombre: 'CI Extranjera' },
        { id: 89, nombre: 'LE' },
        { id: 90, nombre: 'LC' },
        { id: 99, nombre: 'Sin identificar (Consumidor Final)' }
    ];

    // Tipos de comprobante por letra
    const COMPROBANTES = {
        A: { factura: 1, notaDebito: 2, notaCredito: 3 },
        B: { factura: 6, notaDebito: 7, notaCredito: 8 },
        C: { factura: 11, notaDebito: 12, notaCredito: 13 }
    };

    // Alícuotas de IVA (FEParamGetTiposIva). 'EX' = operación exenta (va a ImpOpEx).
    const ALICUOTAS = [
        { id: 5, pct: 21, nombre: '21%' },
        { id: 4, pct: 10.5, nombre: '10,5%' },
        { id: 6, pct: 27, nombre: '27%' },
        { id: 8, pct: 5, nombre: '5%' },
        { id: 9, pct: 2.5, nombre: '2,5%' },
        { id: 3, pct: 0, nombre: '0%' },
        { id: 'EX', pct: 0, nombre: 'Exento' }
    ];

    // Monto a partir del cual una factura a consumidor final debe identificar al comprador.
    // Lo fija ARCA y cambia: cada tienda lo puede ajustar en Configuración.
    const UMBRAL_CF_POR_DEFECTO = 10000000;

    const COND_A = COND_IVA.filter(c => c.clases.includes('A')).map(c => c.id);

    function condIvaNombre(id) {
        const c = COND_IVA.find(x => x.id === Number(id));
        return c ? c.nombre : 'Desconocida';
    }

    function docTipoNombre(id) {
        const d = DOC_TIPOS.find(x => x.id === Number(id));
        return d ? d.nombre : 'Documento';
    }

    function soloDigitos(v) {
        return String(v == null ? '' : v).replace(/\D/g, '');
    }

    // CUIT/CUIL: 11 dígitos y dígito verificador (módulo 11)
    function validarCuit(cuit) {
        const d = soloDigitos(cuit);
        if (d.length !== 11) return false;
        const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
        const suma = pesos.reduce((acc, p, i) => acc + p * Number(d[i]), 0);
        let dv = 11 - (suma % 11);
        if (dv === 11) dv = 0;
        if (dv === 10) return false;
        return dv === Number(d[10]);
    }

    function validarDocumento(docTipo, docNro) {
        const t = Number(docTipo);
        const d = soloDigitos(docNro);
        if (t === 99) return { ok: true };
        if (!d) return { ok: false, error: `Falta el número de ${docTipoNombre(t)}.` };
        if (t === 80 || t === 86) {
            return validarCuit(d) ? { ok: true } : { ok: false, error: `El ${docTipoNombre(t)} ${d} no es válido (revisá los 11 dígitos).` };
        }
        if (t === 96 && (d.length < 6 || d.length > 9)) {
            return { ok: false, error: `El DNI ${d} no es válido.` };
        }
        return { ok: true };
    }

    // Condición del emisor ('RI' | 'MT' | 'EX') -> letras que puede emitir
    function letrasDelEmisor(emisorCond) {
        return emisorCond === 'RI' ? ['A', 'B'] : ['C'];
    }

    // Letra automática según emisor y receptor
    function letraAutomatica(emisorCond, condIvaReceptor) {
        if (emisorCond !== 'RI') return 'C';
        return COND_A.includes(Number(condIvaReceptor)) ? 'A' : 'B';
    }

    /**
     * Decide el comprobante y valida los datos del receptor.
     *
     * @param {Object} p
     *   emisorCond: 'RI' | 'MT' | 'EX'
     *   receptor: { condIva, docTipo, docNro, nombre }   (vacío = consumidor final anónimo)
     *   total: importe total de la venta
     *   letra: 'auto' | 'A' | 'B' | 'C'   (lo elegido en el cobro)
     *   umbralCF: monto desde el cual el consumidor final se identifica
     * @returns {{ ok, letra, cbteTipo, ncTipo, condIva, docTipo, docNro, nombre, errores: string[], avisos: string[] }}
     */
    function determinarComprobante(p) {
        const errores = [];
        const avisos = [];
        const emisorCond = p.emisorCond;
        const r = p.receptor || {};
        const condIva = Number(r.condIva) || 5;
        let docTipo = Number(r.docTipo) || 99;
        let docNro = soloDigitos(r.docNro);
        const total = Number(p.total) || 0;
        const umbral = Number(p.umbralCF) > 0 ? Number(p.umbralCF) : UMBRAL_CF_POR_DEFECTO;

        if (!['RI', 'MT', 'EX'].includes(emisorCond)) {
            errores.push('Falta la condición de IVA de la tienda (Configuración > Facturación electrónica).');
        }
        if (!COND_IVA.some(c => c.id === condIva)) {
            errores.push('Condición de IVA del cliente desconocida.');
        }

        const automatica = letraAutomatica(emisorCond, condIva);
        const pedida = p.letra && p.letra !== 'auto' ? p.letra : automatica;
        const permitidas = letrasDelEmisor(emisorCond);

        if (!permitidas.includes(pedida)) {
            errores.push(emisorCond === 'RI'
                ? 'Un Responsable Inscripto emite Factura A o B, no C.'
                : 'Un Monotributista o Exento solo emite Factura C.');
        } else if (emisorCond === 'RI' && pedida !== automatica) {
            errores.push(pedida === 'A'
                ? `La Factura A es para clientes Responsables Inscriptos o Monotributistas. Este cliente es "${condIvaNombre(condIva)}": corresponde Factura B.`
                : `A un cliente "${condIvaNombre(condIva)}" se le hace Factura A, no B.`);
        }

        // Documento
        if (docTipo === 99) docNro = '';
        if (pedida === 'A' && docTipo !== 80) {
            errores.push('La Factura A requiere el CUIT del cliente.');
        }
        if (condIva !== 5 && docTipo === 99) {
            errores.push(`Un cliente "${condIvaNombre(condIva)}" debe identificarse con su documento (CUIT).`);
        }
        if (condIva === 5 && docTipo === 99 && total >= umbral) {
            errores.push(`Para facturas a consumidor final desde $${umbral.toLocaleString('es-AR')} hay que identificar al comprador (DNI, CUIT o CUIL).`);
        }
        if (docTipo !== 99) {
            const v = validarDocumento(docTipo, docNro);
            if (!v.ok) errores.push(v.error);
        }
        if (total <= 0) errores.push('El total de la venta debe ser mayor a cero.');

        const letra = permitidas.includes(pedida) ? pedida : automatica;
        const cbte = COMPROBANTES[letra] || COMPROBANTES.C;
        return {
            ok: errores.length === 0,
            letra,
            cbteTipo: cbte.factura,
            ncTipo: cbte.notaCredito,
            condIva,
            docTipo,
            docNro: docNro ? Number(docNro) : 0,
            nombre: (r.nombre || '').trim() || (condIva === 5 && docTipo === 99 ? 'Consumidor Final' : ''),
            errores,
            avisos
        };
    }

    // Receptor a partir de un cliente registrado
    function receptorDesdeCliente(customer) {
        if (!customer) return { condIva: 5, docTipo: 99, docNro: '', nombre: '' };
        const dni = soloDigitos(customer.dni);
        let docTipo = parseInt(customer.doc_tipo, 10) || (dni ? (dni.length === 11 ? 80 : 96) : 99);
        if (!dni) docTipo = 99;
        return {
            condIva: parseInt(customer.cond_iva_receptor, 10) || 5,
            docTipo,
            docNro: dni,
            nombre: customer.name || [customer.firstName, customer.lastName].filter(Boolean).join(' ')
        };
    }

    const redondear = (n) => Math.round((Number(n) || 0) * 100) / 100;

    function alicuotaDe(id) {
        const key = id === 'EX' ? 'EX' : Number(id);
        return ALICUOTAS.find(a => a.id === key) || ALICUOTAS[0];
    }

    /**
     * Importes del comprobante.
     *  - Factura C: todo el total es neto, sin IVA discriminado.
     *  - Factura A/B: se agrupa por alícuota, el IVA está incluido en los precios.
     *    Descuentos/recargos de la venta se reparten en proporción entre las alícuotas.
     *    Los productos exentos van a ImpOpEx.
     * @param {{ letra, total, lineas: {importe:number, alicuota:(number|'EX')}[] }} p
     * @returns {{ imp_total, imp_neto, imp_iva, imp_op_ex, iva: {id, base_imp, importe}[] }}
     */
    function calcularImportes(p) {
        const total = redondear(p.total);
        if (p.letra === 'C') {
            return { imp_total: total, imp_neto: total, imp_iva: 0, imp_op_ex: 0, iva: [] };
        }
        const lineas = (p.lineas && p.lineas.length) ? p.lineas : [{ importe: total, alicuota: 5 }];
        const bruto = lineas.reduce((s, l) => s + (Number(l.importe) || 0), 0);
        const factor = bruto > 0 ? total / bruto : 0;

        const grupos = new Map();
        lineas.forEach(l => {
            const a = alicuotaDe(l.alicuota);
            grupos.set(a.id, (grupos.get(a.id) || 0) + (Number(l.importe) || 0) * factor);
        });

        let impOpEx = 0;
        const iva = [];
        grupos.forEach((importe, id) => {
            if (id === 'EX') {
                impOpEx += importe;
                return;
            }
            const pct = alicuotaDe(id).pct;
            const base = redondear(importe / (1 + pct / 100));
            iva.push({ id, base_imp: base, importe: redondear(importe - base) });
        });
        impOpEx = redondear(impOpEx);

        // Que los centavos cierren exacto con el total (ARCA lo exige)
        let impNeto = redondear(iva.reduce((s, a) => s + a.base_imp, 0));
        let impIva = redondear(iva.reduce((s, a) => s + a.importe, 0));
        const dif = redondear(total - impNeto - impIva - impOpEx);
        if (dif !== 0) {
            if (iva.length) {
                const mayor = iva.reduce((m, a) => (a.base_imp > m.base_imp ? a : m), iva[0]);
                mayor.base_imp = redondear(mayor.base_imp + dif);
                impNeto = redondear(impNeto + dif);
            } else {
                impOpEx = redondear(impOpEx + dif);
            }
        }
        iva.sort((a, b) => a.id - b.id);
        return { imp_total: total, imp_neto: impNeto, imp_iva: impIva, imp_op_ex: impOpEx, iva };
    }

    // Líneas de una venta con la alícuota de cada producto (21% si no tiene)
    function lineasDeVenta(venta, productos) {
        return (venta.items || []).map(it => {
            const prod = (productos || []).find(p => p.id === it.id);
            const alicuota = prod && prod.ivaAlicuota !== undefined && prod.ivaAlicuota !== null && prod.ivaAlicuota !== '' ? prod.ivaAlicuota : 5;
            return { importe: (Number(it.price) || 0) * (Number(it.quantity) || 0), alicuota };
        });
    }

    // Fecha local AAAA-MM-DD (Argentina)
    function fechaLocal(d) {
        const x = new Date(d || Date.now());
        const p = (n) => String(n).padStart(2, '0');
        return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`;
    }

    /**
     * URL del código QR que ARCA exige en el comprobante impreso (RG 4892).
     * Devuelve null si a la venta le faltan datos (por ejemplo, ventas viejas sin emisor guardado).
     */
    function urlQrArca(venta) {
        const e = venta && venta.emisor_fiscal;
        if (!e || !venta.cae || !venta.nro_comprobante || !venta.cbte_tipo) return null;
        const partes = String(venta.nro_comprobante).split('-');
        const nroCmp = Number(partes[partes.length - 1]);
        const r = venta.receptor_fiscal || {};
        const datos = {
            ver: 1,
            fecha: fechaLocal(venta.date),
            cuit: Number(soloDigitos(e.cuit)),
            ptoVta: Number(e.pos_number),
            tipoCmp: Number(venta.cbte_tipo),
            nroCmp,
            importe: redondear(venta.total),
            moneda: 'PES',
            ctz: 1,
            tipoCodAut: 'E',
            codAut: Number(venta.cae)
        };
        if (r.docTipo && Number(r.docTipo) !== 99 && Number(r.docNro)) {
            datos.tipoDocRec = Number(r.docTipo);
            datos.nroDocRec = Number(r.docNro);
        }
        return 'https://www.afip.gob.ar/fe/qr/?p=' + btoa(JSON.stringify(datos));
    }

    window.ReglasFiscales = {
        COND_IVA,
        DOC_TIPOS,
        COMPROBANTES,
        ALICUOTAS,
        UMBRAL_CF_POR_DEFECTO,
        condIvaNombre,
        docTipoNombre,
        validarCuit,
        validarDocumento,
        letrasDelEmisor,
        letraAutomatica,
        determinarComprobante,
        receptorDesdeCliente,
        alicuotaDe,
        calcularImportes,
        lineasDeVenta,
        urlQrArca,
        fechaLocal
    };
})();
