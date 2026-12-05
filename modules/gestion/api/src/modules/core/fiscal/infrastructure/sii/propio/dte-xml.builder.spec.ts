import { DatosDteOrigen } from '../../../domain/datos-dte-origen';
import { TipoDte } from '../../../domain/value-objects/tipo-dte.vo';
import { construirDocumento, envolverEnDte } from './dte-xml.builder';

/**
 * LA TRADUCCIÓN A LOS NOMBRES DEL SII.
 *
 * El camino feliz de este archivo ya está probado de la forma más dura posible:
 * `scripts/comparar-con-simpleapi.ts` arma una boleta y la compara contra la
 * que genera el proveedor, y sale idéntica línea por línea. Repetir eso acá no
 * agregaría nada.
 *
 * Lo que estos tests cubren es lo que esa comparación NO ejercitó, porque usó un
 * solo caso: una boleta afecta, sin exento, sin código de sucursal y sin
 * caracteres raros. Son justo los casos que aparecen con el segundo cliente y
 * no con el primero, y que nadie va a notar hasta que el SII rechace.
 */
describe('El documento con los nombres del SII', () => {
  const BASE: DatosDteOrigen = {
    emisor: {
      rut: '10932507-4',
      razonSocial: 'MINIMARKET DE PRUEBA',
      giro: 'VENTA AL POR MENOR',
      actividadEconomica: [471100],
      direccionOrigen: 'LOS CEREZOS 261',
      comunaOrigen: 'TOME',
      fechaResolucion: '0',
      numeroResolucion: 0,
      codigoSucursalSii: null,
    },
    fechaEmision: new Date('2026-08-11T12:00:00-04:00'),
    receptor: { rut: '66666666-6', razonSocial: null, giro: null, direccion: null, comuna: null, ciudad: null },
    totales: { neto: 7059, exento: 0, iva: 1341, total: 8400 },
    detalles: [
      {
        numeroLinea: 1,
        nombre: 'Pan amasado',
        cantidad: 2,
        precioUnitario: 4200,
        monto: 8400,
        exenta: false,
        unidadMedida: 'UN',
      },
    ],
    referencia: null,
  };

  function armar(datos: Partial<DatosDteOrigen> = {}, tipoDte = TipoDte.BOLETA): string {
    return construirDocumento({
      datos: { ...BASE, ...datos },
      tipoDte,
      folio: 7,
      timbre: '<TED version="1.0">…</TED>',
      id: 'T_1',
      momentoDeFirma: new Date('2026-08-11T10:23:45-04:00'),
    });
  }

  it('la boleta lleva indicador de servicio y la factura lleva forma de pago', () => {
    expect(armar()).toContain('<IndServicio>3</IndServicio>');

    const factura = armar({ formaPago: 1 }, TipoDte.FACTURA);
    expect(factura).toContain('<FmaPago>1</FmaPago>');
    expect(factura).not.toContain('IndServicio');
  });

  /**
   * Una venta con productos exentos (los que no pagan IVA) mal declarada le
   * cobra al comerciante un impuesto que no corresponde, o se lo deja de
   * cobrar. Las dos son un problema con el SII, y ninguna se ve en el ticket.
   */
  it('LO EXENTO VA APARTE, en el total y en la línea', () => {
    const conExento = armar({
      totales: { neto: 0, exento: 3000, iva: 0, total: 3000 },
      detalles: [{ ...BASE.detalles[0], nombre: 'Diario', monto: 3000, precioUnitario: 3000, cantidad: 1, exenta: true }],
    });

    expect(conExento).toContain('<MntExe>3000</MntExe>');
    expect(conExento).toContain('<IndExe>1</IndExe>');
    // Sin neto no se declara IVA: mandar `<IVA>0</IVA>` es declarar una venta
    // afecta de cero, que no es lo mismo que una venta exenta.
    expect(conExento).not.toContain('<MntNeto>');
    expect(conExento).not.toContain('<TasaIVA>');
  });

  /**
   * LA BOLETA NO LLEVA `TasaIVA` Y LA FACTURA SÍ.
   *
   * Esta prueba antes exigía la tasa en una boleta, y estaba equivocada: el
   * campo no existe en el formato de boleta del SII. Lo demostró el propio SII
   * el 10-09-2026, rechazando el sobre del set de certificación con
   * "LSX-00204: extra data at end of complex element", que no dice qué sobra.
   */
  /**
   * El formato de boleta declara el emisor con RUT, razón social, giro,
   * sucursal, dirección, comuna y ciudad. La actividad económica no está en esa
   * lista, y mandarla tumba el sobre entero con el mismo "extra data" que no
   * dice qué sobra. En factura sí va.
   */
  /**
   * EL REPARO 260, QUE SALÍA EN TODA BOLETA.
   *
   * El SII suma los montos de las líneas y los contrasta contra el total. La
   * venta guarda sus líneas en NETO y el total en BRUTO, así que nunca
   * cuadraban: "Monto Total No Cuadra con Parciales". Lo descubrió el ciclo
   * completo emitiendo contra certificación el 11-09-2026, folio 31.
   */
  describe('el indicador de montos netos', () => {
    it('LA BOLETA CON LÍNEAS NETAS LO DECLARA: sin esto el SII repara el documento', () => {
      expect(armar()).toContain('<IndMntNeto>2</IndMntNeto>');
    });

    it('con líneas que ya traen el IVA NO va, que es el caso del set de pruebas', () => {
      expect(armar({ lineasConIva: true })).not.toContain('<IndMntNeto>');
    });

    it('la boleta exenta nunca lo lleva: el formato del SII dice que no aplica', () => {
      expect(armar({}, TipoDte.BOLETA_EXENTA)).not.toContain('<IndMntNeto>');
    });

    it('la factura tampoco: sus líneas son netas por definición', () => {
      expect(armar({}, TipoDte.FACTURA)).not.toContain('<IndMntNeto>');
    });

    it('va después del indicador de servicio, que es el orden del formato', () => {
      expect(armar()).toContain('<IndServicio>3</IndServicio>\r\n<IndMntNeto>2</IndMntNeto>');
    });
  });

  it('LA BOLETA NO LLEVA ACTIVIDAD ECONÓMICA, la factura sí', () => {
    expect(armar()).not.toContain('<Acteco>');
    expect(armar({}, TipoDte.FACTURA)).toContain('<Acteco>471100</Acteco>');
  });

  it('LA BOLETA NO LLEVA TASA DE IVA: no existe en su formato', () => {
    const xml = armar();

    expect(xml).toContain('<MntNeto>7059</MntNeto>\r\n<IVA>1341</IVA>');
    expect(xml).not.toContain('<TasaIVA>');
  });

  it('la factura sí la lleva, y va entre el neto y el IVA', () => {
    const xml = armar({}, TipoDte.FACTURA);

    expect(xml).toContain('<MntNeto>7059</MntNeto>\r\n<TasaIVA>19</TasaIVA>\r\n<IVA>1341</IVA>');
  });

  /**
   * El orden lo fija `DTE_v10.xsd` y el SII lo hace cumplir. Solo se nota en un
   * documento que tenga afecto Y exento a la vez, que es el caso raro: con uno
   * solo de los dos, cualquier orden pasa.
   */
  it('MntNeto va ANTES de MntExe cuando hay los dos', () => {
    const xml = armar({ totales: { neto: 10689, exento: 2000, iva: 2031, total: 14720 } });

    expect(xml).toContain('<MntNeto>10689</MntNeto>\r\n<MntExe>2000</MntExe>');
  });

  /**
   * A QUÉ DOCUMENTO SE REFIERE ESTE.
   *
   * Sin este bloque una nota de crédito no dice qué corrige, y el SII la
   * rechaza. Y sin él tampoco se puede correr el set de certificación de
   * boleta, que exige que cada documento declare qué caso está respondiendo.
   */
  /**
   * LOS DESCUENTOS, QUE LA BOLETA NUNCA NECESITÓ Y LA FACTURA SÍ.
   *
   * El set de certificación de factura los exige: un caso con descuento por
   * línea (8% y 19%) y otro con un descuento global del 18% sobre los ítems
   * afectos.
   */
  /**
   * LOS NOMBRES QUE CAMBIAN ENTRE BOLETA Y FACTURA.
   *
   * Es la misma razón social y el mismo giro, con dos nombres distintos según
   * el documento. Con el equivocado el SII rechaza TODAS las facturas, y lo
   * descubrimos validando el set de factura contra el esquema, sin mandar nada.
   */
  describe('el emisor no se escribe igual en los dos', () => {
    it('LA FACTURA DICE RznSoc Y GiroEmis', () => {
      const xml = armar({}, TipoDte.FACTURA);

      expect(xml).toContain('<RznSoc>MINIMARKET DE PRUEBA</RznSoc>');
      expect(xml).toContain('<GiroEmis>VENTA AL POR MENOR</GiroEmis>');
      expect(xml).not.toContain('<RznSocEmisor>');
      expect(xml).not.toContain('<GiroEmisor>');
    });

    it('la boleta dice RznSocEmisor y GiroEmisor', () => {
      const xml = armar();

      expect(xml).toContain('<RznSocEmisor>MINIMARKET DE PRUEBA</RznSocEmisor>');
      expect(xml).toContain('<GiroEmisor>VENTA AL POR MENOR</GiroEmisor>');
      expect(xml).not.toContain('<RznSoc>');
      expect(xml).not.toContain('<GiroEmis>');
    });
  });

  /**
   * Pasa en las notas que solo corrigen un texto: llevan su línea para explicar
   * qué se corrige, y ningún monto. El esquema exige un mínimo de 0.000001 en
   * `PrcItem` y el campo es opcional, así que la forma de decir "sin precio" es
   * no decirlo.
   */
  /**
   * LA GUÍA DE DESPACHO DESCRIBE UN TRASLADO, y eso son dos datos: por qué se
   * mueve la mercadería y quién la mueve. El set lo exige en las tres guías.
   */
  describe('el traslado de la guía de despacho', () => {
    it('va entre la fecha y el resto, que es el orden del esquema', () => {
      const xml = armar({ indicadorTraslado: 1, tipoDespacho: 2 }, TipoDte.GUIA_DESPACHO);

      expect(xml).toContain(
        '<FchEmis>2026-08-11</FchEmis>\r\n<TipoDespacho>2</TipoDespacho>\r\n<IndTraslado>1</IndTraslado>',
      );
    });

    it('un documento que no es guía no los lleva', () => {
      const xml = armar({}, TipoDte.FACTURA);

      expect(xml).not.toContain('<IndTraslado>');
      expect(xml).not.toContain('<TipoDespacho>');
    });
  });

  /**
   * EL GIRO DEL RECEPTOR CORTA EN 40, la mitad que el del emisor. Un cliente
   * con giro largo rompía la factura, y el SII no dice cuál fue el campo.
   */
  describe('los largos del receptor', () => {
    const largo = {
      receptor: {
        rut: '76123456-0',
        razonSocial: 'COMERCIAL LOS ANDES SPA',
        giro: 'ACTIVIDADES DE CONSULTORIA DE INFORMATICA Y DE GESTION DE INSTALACIONES',
        direccion: 'AV LAS CONDES 1234',
        comuna: 'LAS CONDES',
        ciudad: null,
      },
    };

    it('EL GIRO SE CORTA EN 40, no en 80 como el del emisor', () => {
      const xml = armar(largo, TipoDte.FACTURA);
      const giro = xml.match(/<GiroRecep>([^<]*)<\/GiroRecep>/)?.[1] ?? '';

      expect(giro.length).toBe(40);
      expect(giro).toBe('ACTIVIDADES DE CONSULTORIA DE INFORMATICA'.slice(0, 40));
    });

    it('un giro corto no se toca', () => {
      const corto = { receptor: { ...largo.receptor, giro: 'VENTA AL POR MAYOR' } };

      expect(armar(corto, TipoDte.FACTURA)).toContain('<GiroRecep>VENTA AL POR MAYOR</GiroRecep>');
    });
  });

  describe('el precio en cero', () => {
    const sinPrecio = {
      detalles: [
        {
          numeroLinea: 1,
          nombre: 'CORRIGE GIRO DEL RECEPTOR',
          cantidad: 1,
          precioUnitario: 0,
          monto: 0,
          exenta: false,
          unidadMedida: '',
        },
      ],
    };

    it('NO SE ESCRIBE COMO 0: el esquema no lo acepta', () => {
      const xml = armar(sinPrecio);

      expect(xml).not.toContain('<PrcItem>0</PrcItem>');
      expect(xml).toContain('<NmbItem>CORRIGE GIRO DEL RECEPTOR</NmbItem>');
      expect(xml).toContain('<MontoItem>0</MontoItem>');
    });

    it('con precio de verdad sí va', () => {
      expect(armar()).toContain('<PrcItem>');
    });
  });

  /**
   * Una nota de crédito del set lleva DOS: la que apunta a la factura que
   * corrige, y la que marca qué caso del set está respondiendo.
   */
  describe('varias referencias', () => {
    const dos = [
      {
        tipoDocumento: '33',
        numero: 12,
        fecha: new Date('2026-09-11T12:00:00-03:00'),
        motivo: 'ANULA FACTURA',
        codigoReferencia: 1,
        folioReferencia: 12,
        tipoDteReferencia: 33,
      },
      {
        tipoDocumento: 'SET',
        numero: 7,
        fecha: new Date('2026-09-11T12:00:00-03:00'),
        motivo: 'CASO-7',
        codigoReferencia: 0,
        folioReferencia: null,
        tipoDteReferencia: null,
      },
    ];

    it('SE NUMERAN EN ORDEN: el SII las lee por ese número, no por posición', () => {
      const xml = armar({ referencias: dos }, TipoDte.NOTA_CREDITO);

      expect(xml).toContain('<NroLinRef>1</NroLinRef>\r\n<TpoDocRef>33</TpoDocRef>');
      expect(xml).toContain('<NroLinRef>2</NroLinRef>\r\n<TpoDocRef>SET</TpoDocRef>');
    });

    it('la lista manda sobre la referencia única', () => {
      const xml = armar({ referencia: dos[0], referencias: [dos[1]] }, TipoDte.NOTA_CREDITO);

      expect(xml).toContain('<RazonRef>CASO-7</RazonRef>');
      expect(xml).not.toContain('ANULA FACTURA');
    });
  });

  describe('los descuentos', () => {
    const conDescuentoDeLinea = {
      detalles: [
        {
          numeroLinea: 1,
          nombre: 'Pañuelo AFECTO',
          cantidad: 633,
          precioUnitario: 4924,
          descuentoPct: 8,
          monto: 2867541,
          exenta: false,
          unidadMedida: '',
        },
      ],
    };

    it('el descuento de la línea va ENTRE el precio y el monto', () => {
      expect(armar(conDescuentoDeLinea)).toContain(
        '<PrcItem>4924</PrcItem>\r\n<DescuentoPct>8</DescuentoPct>\r\n<MontoItem>2867541</MontoItem>',
      );
    });

    it('una línea sin descuento no escribe las etiquetas vacías', () => {
      const xml = armar();

      expect(xml).not.toContain('<DescuentoPct>');
      expect(xml).not.toContain('<DescuentoMonto>');
    });

    it('EL DESCUENTO GLOBAL VA DESPUÉS DEL DETALLE Y ANTES DE LA REFERENCIA', () => {
      const xml = armar({
        descuentosGlobales: [{ tipo: 'D', tipoValor: '%', valor: 18, glosa: 'Descuento global' }],
        referencia: {
          tipoDocumento: '33',
          numero: 1,
          fecha: new Date('2026-09-11T12:00:00-03:00'),
          motivo: 'ANULA',
          codigoReferencia: 1,
          folioReferencia: null,
          tipoDteReferencia: null,
        },
      });

      expect(xml.indexOf('</Detalle>')).toBeLessThan(xml.indexOf('<DscRcgGlobal>'));
      expect(xml.indexOf('</DscRcgGlobal>')).toBeLessThan(xml.indexOf('<Referencia>'));
    });

    it('se escribe entero, en el orden del esquema', () => {
      const xml = armar({
        descuentosGlobales: [{ tipo: 'D', tipoValor: '%', valor: 18, glosa: 'Descuento global' }],
      });

      expect(xml).toContain(
        '<DscRcgGlobal>\r\n<NroLinDR>1</NroLinDR>\r\n<TpoMov>D</TpoMov>\r\n' +
          '<GlosaDR>Descuento global</GlosaDR>\r\n<TpoValor>%</TpoValor>\r\n<ValorDR>18</ValorDR>\r\n</DscRcgGlobal>',
      );
    });

    it('SOBRE LOS AFECTOS NO LLEVA INDICADOR, sobre los exentos sí', () => {
      const sobreAfectos = armar({ descuentosGlobales: [{ tipo: 'D', tipoValor: '%', valor: 18 }] });
      const sobreExentos = armar({
        descuentosGlobales: [{ tipo: 'D', tipoValor: '%', valor: 18, sobreExentos: true }],
      });

      expect(sobreAfectos).not.toContain('<IndExeDR>');
      expect(sobreExentos).toContain('<IndExeDR>1</IndExeDR>');
    });

    it('sin descuentos globales no aparece el bloque', () => {
      expect(armar()).not.toContain('<DscRcgGlobal>');
    });
  });

  describe('la referencia', () => {
    const DEL_SET = {
      tipoDocumento: '',
      numero: 4,
      fecha: new Date('2026-09-10T12:00:00-03:00'),
      motivo: 'CASO-4',
      codigoReferencia: 0,
      codigoTexto: 'SET',
      folioReferencia: null,
      tipoDteReferencia: null,
    };

    it('no aparece cuando el documento no referencia nada', () => {
      expect(armar()).not.toContain('<Referencia>');
    });

    it('va DESPUÉS del detalle y ANTES del timbre, que es el orden del esquema', () => {
      const xml = armar({ referencia: DEL_SET });

      expect(xml.indexOf('</Detalle>')).toBeLessThan(xml.indexOf('<Referencia>'));
      expect(xml.indexOf('</Referencia>')).toBeLessThan(xml.indexOf('<TED'));
    });

    it('la del set marca el caso con CodRef=SET, tal como lo pide el SII', () => {
      expect(armar({ referencia: DEL_SET })).toContain(
        '<Referencia>\r\n<NroLinRef>1</NroLinRef>\r\n<CodRef>SET</CodRef>\r\n<RazonRef>CASO-4</RazonRef>\r\n</Referencia>',
      );
    });

    it('LA BOLETA NO LLEVA FchRef: no existe en su formato', () => {
      expect(armar({ referencia: DEL_SET })).not.toContain('<FchRef>');
    });

    it('la factura sí lo lleva, con el tipo y folio del documento corregido', () => {
      const deNotaDeCredito = {
        ...DEL_SET,
        tipoDocumento: '33',
        numero: 128,
        codigoTexto: undefined,
        codigoReferencia: 1,
        motivo: 'ANULA FACTURA',
      };
      const xml = armar({ referencia: deNotaDeCredito }, TipoDte.NOTA_CREDITO);

      expect(xml).toContain('<TpoDocRef>33</TpoDocRef>\r\n<FolioRef>128</FolioRef>');
      expect(xml).toContain('<FchRef>2026-09-10</FchRef>');
      expect(xml).toContain('<CodRef>1</CodRef>\r\n<RazonRef>ANULA FACTURA</RazonRef>');
    });
  });

  /**
   * El código de sucursal identifica el local ante el SII. Mandarlo vacío o en
   * cero sería declarar una sucursal que no existe; no mandarlo cuando el local
   * lo tiene declarado es emitir desde una sucursal equivocada.
   */
  it('el código de sucursal solo aparece cuando el local lo tiene declarado', () => {
    expect(armar()).not.toContain('CdgSIISucur');

    const conSucursal = armar({ emisor: { ...BASE.emisor, codigoSucursalSii: '81303104' } });
    expect(conSucursal).toContain('<CdgSIISucur>81303104</CdgSIISucur>');
  });

  it('un negocio con varias actividades las declara todas en su factura', () => {
    const xml = armar(
      { emisor: { ...BASE.emisor, actividadEconomica: [471100, 472101] } },
      TipoDte.FACTURA,
    );

    expect(xml).toContain('<Acteco>471100</Acteco>\r\n<Acteco>472101</Acteco>');
  });

  it('sin receptor conocido, la boleta sale a consumidor final', () => {
    expect(armar()).toContain('<RznSocRecep>Consumidor Final</RznSocRecep>');
  });

  it('la factura sí lleva los datos del receptor cuando los hay', () => {
    const xml = armar(
      {
        receptor: {
          rut: '76192083-9',
          razonSocial: 'CLIENTE SPA',
          giro: 'COMERCIO',
          direccion: 'AVENIDA 100',
          comuna: 'CONCEPCION',
          ciudad: null,
        },
        formaPago: 2,
      },
      TipoDte.FACTURA,
    );

    expect(xml).toContain('<GiroRecep>COMERCIO</GiroRecep>');
    expect(xml).toContain('<DirRecep>AVENIDA 100</DirRecep>');
    expect(xml).toContain('<CmnaRecep>CONCEPCION</CmnaRecep>');
  });

  /**
   * El SII no acepta decimales en pesos. Un `8399.6` colado en cualquier monto
   * hace que rechace el documento entero, y el redondeo tiene que ser el mismo
   * en el timbre y en el cuerpo o no cuadran entre sí.
   *
   * EL PRECIO POR UNIDAD NO ES UN MONTO (24-10-2026): el esquema lo declara
   * con 6 decimales, y redondearlo al peso hacía que el precio por la cantidad
   * no diera el monto de la línea.
   */
  it('NINGÚN MONTO LLEVA DECIMALES, en ninguna parte; el precio por unidad sí, hasta 6', () => {
    const xml = armar({
      totales: { neto: 7058.6, exento: 0, iva: 1341.4, total: 8399.6 },
      detalles: [{ ...BASE.detalles[0], precioUnitario: 4199.8000004, monto: 8399.6 }],
    });

    expect(xml.replace(/<PrcItem>[^<]*<\/PrcItem>/, '')).not.toMatch(/>\d+\.\d/);
    expect(xml).toContain('<MntTotal>8400</MntTotal>');
    expect(xml).toContain('<PrcItem>4199.8</PrcItem>');
  });

  it('un negocio que se llama "Pérez & Hijos" no rompe el XML', () => {
    const xml = armar({ emisor: { ...BASE.emisor, razonSocial: 'Pérez & Hijos' } });

    expect(xml).toContain('<RznSocEmisor>Pérez &amp; Hijos</RznSocEmisor>');
  });

  it('los nombres largos se recortan donde el SII corta', () => {
    const xml = armar({
      detalles: [{ ...BASE.detalles[0], nombre: 'A'.repeat(120), unidadMedida: 'UNIDADES' }],
    });

    expect(xml).toContain(`<NmbItem>${'A'.repeat(80)}</NmbItem>`);
    expect(xml).toContain('<UnmdItem>UNID</UnmdItem>');
  });

  it('las líneas se numeran desde 1 y en orden', () => {
    const xml = armar({
      detalles: [
        { ...BASE.detalles[0], nombre: 'Pan' },
        { ...BASE.detalles[0], nombre: 'Leche' },
      ],
    });

    expect(xml).toContain('<NroLinDet>1</NroLinDet>\r\n<NmbItem>Pan</NmbItem>');
    expect(xml).toContain('<NroLinDet>2</NroLinDet>\r\n<NmbItem>Leche</NmbItem>');
  });

  /**
   * La separación entre etiquetas NO es estética: la firma del documento se
   * calcula sobre estos bytes exactos. Un `\n` donde va `\r\n` da una firma que
   * no valida, y el SII lo rechaza sin decir por qué.
   */
  it('LAS ETIQUETAS SE SEPARAN CON \\r\\n, porque la firma cuenta esos bytes', () => {
    const xml = armar();

    expect(xml).toContain('\r\n');
    expect(xml).not.toMatch(/[^\r]\n/);
  });

  it('el mismo documento da siempre el mismo XML', () => {
    expect(armar()).toBe(armar());
  });

  it('el envoltorio declara la codificación que el SII espera', () => {
    const sinFirmar = envolverEnDte(armar(), null);

    expect(sinFirmar.startsWith('<?xml version="1.0" encoding="iso-8859-1"?>')).toBe(true);
    expect(sinFirmar).toContain('<DTE version="1.0">');
    expect(sinFirmar.endsWith('</DTE>')).toBe(true);
  });

  it('la firma entra después del documento y antes de cerrar', () => {
    const firmado = envolverEnDte(armar(), '<Signature>x</Signature>');

    expect(firmado).toContain('</Documento>\r\n<Signature>x</Signature>\r\n</DTE>');
  });
});
