import {
  EmisorPropioDteAdapter,
  sinDeclaracionXml,
  contarPorTipo,
  mapearEstadoDeBoletas,
  mapearEstadoDeFactura,
  veredictoDelDocumento,
  veredictoDeLaFactura,
} from './emisor-propio-dte.adapter';
import { DocumentoParaSobre } from '../../domain/ports/emisor-dte.port';
import { EstadoDelEnvioDeBoletas } from './propio/envio-boleta-sii';
import { construirSetDte } from './propio/sobre-xml.builder';
import { armarFacturaDePruebas, documentoAceptadoDePruebas } from './factura-de-pruebas';

/**
 * El adapter es ensamblaje: las piezas de `./propio` ya tienen sus specs
 * (sobres, firma, autenticación, canales). Acá se prueba lo que el adapter
 * agrega por su cuenta: la traducción de las respuestas del SII al vocabulario
 * del puerto, y las dos transformaciones del sobre (quitar la declaración XML
 * y el inventario por tipo).
 */

function estadoDeBoletas(parcial: Partial<EstadoDelEnvioDeBoletas>): EstadoDelEnvioDeBoletas {
  return {
    estado: 'EPR',
    fechaRecepcion: null,
    estadistica: [],
    reparos: [],
    ...parcial,
  };
}

function documentoDeTipo(codigo: number): DocumentoParaSobre {
  return { dte: { tipoDte: { codigo } } as DocumentoParaSobre['dte'], xmlFirmado: '<DTE/>' };
}

describe('sinDeclaracionXml', () => {
  it('quita la declaración con su salto de línea', () => {
    const xml = '<?xml version="1.0" encoding="iso-8859-1"?>\r\n<DTE version="1.0">…</DTE>';
    expect(sinDeclaracionXml(xml)).toBe('<DTE version="1.0">…</DTE>');
  });

  it('deja intacto un XML que no la trae', () => {
    expect(sinDeclaracionXml('<DTE/>')).toBe('<DTE/>');
  });
});

describe('contarPorTipo', () => {
  it('un SubTotDTE por tipo, ordenado por código', () => {
    const documentos = [documentoDeTipo(61), documentoDeTipo(39), documentoDeTipo(39)];
    expect(contarPorTipo(documentos)).toEqual([
      { tipoDte: 39, cantidad: 2 },
      { tipoDte: 61, cantidad: 1 },
    ]);
  });
});

describe('el sobre con tipos mezclados', () => {
  it('declara un SubTotDTE por tipo en la carátula', () => {
    const setDte = construirSetDte({
      rutEmisor: '76543210-K',
      rutEnvia: '11111111-1',
      fechaResolucion: '2020-01-01',
      numeroResolucion: 0,
      documentos: ['<DTE>a</DTE>', '<DTE>b</DTE>', '<DTE>c</DTE>'],
      tipoDte: 39,
      tipos: [
        { tipoDte: 39, cantidad: 2 },
        { tipoDte: 61, cantidad: 1 },
      ],
      esBoleta: true,
      id: 'SetDoc',
      momento: new Date(2026, 7, 14, 12, 0, 0),
    });

    expect(setDte.match(/<SubTotDTE>/g)).toHaveLength(2);
    expect(setDte).toContain('<TpoDTE>39</TpoDTE>\r\n<NroDTE>2</NroDTE>');
    expect(setDte).toContain('<TpoDTE>61</TpoDTE>\r\n<NroDTE>1</NroDTE>');
  });

  it('sin tipos declarados, un solo SubTotDTE con el total (el caso verificado contra sobres reales)', () => {
    const setDte = construirSetDte({
      rutEmisor: '76543210-K',
      rutEnvia: '11111111-1',
      fechaResolucion: '2020-01-01',
      numeroResolucion: 0,
      documentos: ['<DTE>a</DTE>', '<DTE>b</DTE>'],
      tipoDte: 39,
      esBoleta: true,
      id: 'SetDoc',
      momento: new Date(2026, 7, 14, 12, 0, 0),
    });

    expect(setDte.match(/<SubTotDTE>/g)).toHaveLength(1);
    expect(setDte).toContain('<TpoDTE>39</TpoDTE>\r\n<NroDTE>2</NroDTE>');
  });
});

describe('mapearEstadoDeBoletas', () => {
  it('EPR con todo aceptado es aceptado', () => {
    const veredicto = mapearEstadoDeBoletas(
      estadoDeBoletas({
        estadistica: [{ tipo: 39, informados: 3, aceptados: 3, rechazados: 0, reparos: 0 }],
      }),
    );
    expect(veredicto.codigo).toBe('aceptado');
    expect(veredicto.aceptados).toBe(3);
  });

  it('EPR no es aprobado: con todas rechazadas es rechazado', () => {
    const veredicto = mapearEstadoDeBoletas(
      estadoDeBoletas({
        estadistica: [{ tipo: 39, informados: 2, aceptados: 0, rechazados: 2, reparos: 0 }],
        reparos: [
          { tipo: 39, folio: 7, estado: 'RCH', descripcion: 'firma inválida', errores: [] },
          { tipo: 39, folio: 8, estado: 'RCH', descripcion: 'firma inválida', errores: [] },
        ],
      }),
    );
    expect(veredicto.codigo).toBe('rechazado');
    expect(veredicto.glosa).toContain('firma inválida');
  });

  it('mezcla de aceptadas y rechazadas, con el rechazo nombrado, es mixto', () => {
    const veredicto = mapearEstadoDeBoletas(
      estadoDeBoletas({
        estadistica: [{ tipo: 39, informados: 3, aceptados: 2, rechazados: 1, reparos: 0 }],
        reparos: [{ tipo: 39, folio: 7, estado: 'RCH', descripcion: 'monto no cuadra', errores: [] }],
      }),
    );
    expect(veredicto.codigo).toBe('mixto');
    // F4.10: el detalle ya viene en la respuesta del sobre, sin otra consulta.
    expect(veredicto.veredictoDe!(39, 7)).toMatchObject({ codigo: 'rechazado', glosa: 'monto no cuadra' });
    expect(veredicto.veredictoDe!(39, 8)).toMatchObject({ codigo: 'aceptado' });
  });

  /**
   * F4.6 del ciclo fiscal del 01-12: un envío procesado con un rechazo que no
   * dice de qué boleta es. Antes las que no aparecían en el detalle quedaban
   * aceptadas, y una de ellas era la rechazada.
   */
  describe('un rechazo que no dice de qué boleta es (F4.6)', () => {
    it('la estadística cuenta un rechazo y el detalle no lo nombra: a revisión, ninguna aceptada', () => {
      const veredicto = mapearEstadoDeBoletas(
        estadoDeBoletas({ estadistica: [{ tipo: 39, informados: 3, aceptados: 2, rechazados: 1, reparos: 0 }] }),
      );
      expect(veredicto.codigo).toBe('revisar');
      expect(veredicto.veredictoDe!(39, 8)).toBeNull();
    });

    it('un rechazo de firma sin tipo ni folio: las nombradas se resuelven, el resto a revisión', () => {
      const veredicto = mapearEstadoDeBoletas(
        estadoDeBoletas({
          estadistica: [{ tipo: 39, informados: 3, aceptados: 1, rechazados: 1, reparos: 1 }],
          reparos: [
            { tipo: null, folio: null, estado: 'RCH', descripcion: 'firma inválida', errores: [] },
            { tipo: 39, folio: 8, estado: 'RLV', descripcion: 'reparo leve', errores: [] },
          ],
        }),
      );
      expect(veredicto.codigo).toBe('revisar');
      expect(veredicto.veredictoDe!(39, 8)).toMatchObject({ codigo: 'aceptado_con_reparos' });
      expect(veredicto.veredictoDe!(39, 9)).toBeNull();
    });
  });

  /**
   * F4.10: un envío con reparos y sin rechazos se daba por aceptado a secas.
   * Las boletas entraron, pero las que tienen reparo quedan "con reparos".
   */
  describe('reparos sin rechazos (F4.10)', () => {
    it('no es aceptado a secas: la del reparo queda con reparos y las demás aceptadas', () => {
      const veredicto = mapearEstadoDeBoletas(
        estadoDeBoletas({
          estadistica: [{ tipo: 39, informados: 3, aceptados: 2, rechazados: 0, reparos: 1 }],
          reparos: [{ tipo: 39, folio: 8, estado: 'RPR', descripcion: 'giro muy largo', errores: [] }],
        }),
      );
      expect(veredicto.codigo).toBe('mixto');
      expect(veredicto.veredictoDe!(39, 8)).toMatchObject({ codigo: 'aceptado_con_reparos', glosa: 'giro muy largo' });
      expect(veredicto.veredictoDe!(39, 7)).toMatchObject({ codigo: 'aceptado' });
    });

    it('si el detalle no dice de qué boleta es el reparo, ninguna queda aceptada a secas', () => {
      const veredicto = mapearEstadoDeBoletas(
        estadoDeBoletas({ estadistica: [{ tipo: 39, informados: 3, aceptados: 2, rechazados: 0, reparos: 1 }] }),
      );
      expect(veredicto.codigo).toBe('mixto');
      expect(veredicto.veredictoDe!(39, 7)).toMatchObject({ codigo: 'aceptado_con_reparos' });
    });
  });

  /** F4.8: la tabla de estados del SII, para los dos canales. */
  describe('los estados que antes se leían mal (F4.8)', () => {
    it('RPT (repetido) NO es rechazo: el SII ya tiene ese envío, va a revisión', () => {
      const veredicto = mapearEstadoDeBoletas(estadoDeBoletas({ estado: 'RPT' }));
      expect(veredicto.codigo).toBe('revisar');
      expect(veredicto.glosa).toBe('RPT: el SII dice que ese envío ya lo tenía (repetido)');
    });

    it('VOF (no encontró el archivo) va a revisión, no a rechazo', () => {
      expect(mapearEstadoDeBoletas(estadoDeBoletas({ estado: 'VOF' })).codigo).toBe('revisar');
    });

    it('RCO (consistencia) es rechazo del envío', () => {
      expect(mapearEstadoDeBoletas(estadoDeBoletas({ estado: 'RCO' })).codigo).toBe('rechazado');
    });

    it('PRD sigue en proceso, y un estado que no conocemos va a revisión', () => {
      expect(mapearEstadoDeBoletas(estadoDeBoletas({ estado: 'PRD' })).codigo).toBe('en_proceso');
      expect(mapearEstadoDeBoletas(estadoDeBoletas({ estado: 'XYZ' })).codigo).toBe('revisar');
    });
  });

  it('un estado no terminal sigue en proceso', () => {
    const veredicto = mapearEstadoDeBoletas(estadoDeBoletas({ estado: 'REC' }));
    expect(veredicto.codigo).toBe('en_proceso');
  });

  it('suma la estadística de los dos tipos del sobre', () => {
    const veredicto = mapearEstadoDeBoletas(
      estadoDeBoletas({
        estadistica: [
          { tipo: 39, informados: 2, aceptados: 2, rechazados: 0, reparos: 0 },
          { tipo: 61, informados: 1, aceptados: 1, rechazados: 0, reparos: 0 },
        ],
      }),
    );
    expect(veredicto.aceptados).toBe(3);
    expect(veredicto.codigo).toBe('aceptado');
  });
});

describe('mapearEstadoDeFactura', () => {
  it('EPR limpio es aceptado, con la glosa humana del estado', () => {
    const veredicto = mapearEstadoDeFactura({
      estado: 'EPR',
      glosa: null,
      trackId: '123',
      informados: 1,
      aceptados: 1,
      rechazados: 0,
      reparos: 0,
      porTipo: [],
    });
    expect(veredicto.codigo).toBe('aceptado');
    expect(veredicto.glosa).toBe('el SII terminó de procesarlo');
  });

  it('RFR es rechazo del sobre entero', () => {
    const veredicto = mapearEstadoDeFactura({
      estado: 'RFR',
      glosa: null,
      trackId: '123',
      informados: null,
      aceptados: null,
      rechazados: null,
      reparos: null,
      porTipo: [],
    });
    expect(veredicto.codigo).toBe('rechazado');
  });

  /**
   * LOS DOS QUE EL SII CONTESTÓ DE VERDAD Y EL MAPEO NO CONOCÍA.
   *
   * Salieron el 10 y 11-09-2026, consultando envíos nuestros contra
   * certificación. Los dos caían en `en_proceso`, así que el sistema los
   * reagendaba hasta agotar los reintentos y terminaban en revisión manual: un
   * documento que el SII ya había respondido, esperando a que alguien lo mirara.
   */
  it('RCH ES RECHAZO, no "todavía no sé": el SII ya contestó que no', () => {
    const veredicto = mapearEstadoDeFactura({
      estado: 'RCH',
      glosa: 'Rechazado por errores en informacion',
      trackId: '0258131014',
      informados: null,
      aceptados: null,
      rechazados: null,
      reparos: null,
      porTipo: [],
    });

    expect(veredicto.codigo).toBe('rechazado');
    expect(veredicto.glosa).toBe('rechazado por errores en la información');
  });

  it('RPR entró, pero con algo que mirar: es mixto y no queda en proceso', () => {
    const veredicto = mapearEstadoDeFactura({
      estado: 'RPR',
      glosa: 'Aceptado con Reparos',
      trackId: '0258235748',
      informados: null,
      aceptados: null,
      rechazados: null,
      reparos: null,
      porTipo: [],
    });

    expect(veredicto.codigo).toBe('mixto');
    expect(veredicto.glosa).toContain('aceptado con reparos');
  });

  it('el "sin permiso de envío" se lee, en vez de mostrar un 106 pelado', () => {
    const veredicto = mapearEstadoDeFactura({
      estado: '106',
      glosa: 'Usuario sin permiso de envio',
      trackId: null,
      informados: null,
      aceptados: null,
      rechazados: null,
      reparos: null,
      porTipo: [],
    });

    expect(veredicto.glosa).toBe('el RUT que firma no tiene permiso de envío por esta empresa');
  });

  describe('los estados que quedaban "en proceso" 48 horas (F4.8)', () => {
    const conEstado = (estado: string) =>
      mapearEstadoDeFactura({
        estado,
        glosa: null,
        trackId: '123',
        informados: null,
        aceptados: null,
        rechazados: null,
        reparos: null,
        porTipo: [],
      });

    it('RPT, VOF y 106 van a revisión: el SII ya contestó, y no es rechazo', () => {
      expect(conEstado('RPT').codigo).toBe('revisar');
      expect(conEstado('VOF').codigo).toBe('revisar');
      expect(conEstado('106').codigo).toBe('revisar');
    });

    it('RCO es rechazo', () => {
      expect(conEstado('RCO').codigo).toBe('rechazado');
    });

    it('un error de la sesión (001) es de la consulta, no del envío: se vuelve a preguntar', () => {
      expect(conEstado('001').codigo).toBe('en_proceso');
    });

    it('lo que no conocemos va a revisión, nunca a aceptado ni a rechazado', () => {
      expect(conEstado('XYZ').codigo).toBe('revisar');
    });
  });

  /**
   * F4.2 del ciclo fiscal del 01-12: el SII manda un renglón por tipo. Con una
   * factura aceptada y una nota de crédito rechazada en el mismo sobre, el
   * sobre entero quedaba aceptado.
   */
  describe('un sobre con dos tipos de documento (F4.2)', () => {
    const procesado = (porTipo: Parameters<typeof mapearEstadoDeFactura>[0]['porTipo']) =>
      mapearEstadoDeFactura({
        estado: 'EPR',
        glosa: 'Envio Procesado',
        trackId: '0258131014',
        informados: porTipo.reduce((s, l) => s + l.informados, 0),
        aceptados: porTipo.reduce((s, l) => s + l.aceptados, 0),
        rechazados: porTipo.reduce((s, l) => s + l.rechazados, 0),
        reparos: porTipo.reduce((s, l) => s + l.reparos, 0),
        porTipo,
      });

    it('la 33 aceptada y la 61 rechazada: mixto, y cada una con lo suyo', () => {
      const veredicto = procesado([
        { tipo: 33, informados: 1, aceptados: 1, rechazados: 0, reparos: 0 },
        { tipo: 61, informados: 1, aceptados: 0, rechazados: 1, reparos: 0 },
      ]);
      expect(veredicto.codigo).toBe('mixto');
      expect(veredicto.veredictoDe!(33, 10)?.codigo).toBe('aceptado');
      expect(veredicto.veredictoDe!(61, 4)?.codigo).toBe('rechazado');
    });

    it('un tipo con aceptados y rechazados a la vez no deja saber cuál fue: a revisión', () => {
      const veredicto = procesado([{ tipo: 33, informados: 2, aceptados: 1, rechazados: 1, reparos: 0 }]);
      expect(veredicto.veredictoDe!(33, 10)).toBeNull();
    });

    it('un tipo con reparos y sin rechazos entró: con reparos', () => {
      const veredicto = procesado([
        { tipo: 33, informados: 2, aceptados: 1, rechazados: 0, reparos: 1 },
        { tipo: 61, informados: 1, aceptados: 0, rechazados: 1, reparos: 0 },
      ]);
      expect(veredicto.veredictoDe!(33, 10)?.codigo).toBe('aceptado_con_reparos');
    });
  });

  it('PDR sigue en proceso', () => {
    const veredicto = mapearEstadoDeFactura({
      estado: 'PDR',
      glosa: null,
      trackId: '123',
      informados: null,
      aceptados: null,
      rechazados: null,
      reparos: null,
      porTipo: [],
    });
    expect(veredicto.codigo).toBe('en_proceso');
  });
});

describe('veredictoDelDocumento', () => {
  const conReparos = estadoDeBoletas({
    estadistica: [{ tipo: 39, informados: 3, aceptados: 1, rechazados: 1, reparos: 1 }],
    reparos: [
      { tipo: 39, folio: 7, estado: 'RCH', descripcion: 'monto no cuadra', errores: [] },
      { tipo: 39, folio: 8, estado: 'RLV', descripcion: 'reparo leve', errores: [] },
    ],
  });

  it('el folio rechazado en el detalle es rechazado, con su motivo', () => {
    const veredicto = veredictoDelDocumento(conReparos, 39, 7);
    expect(veredicto.codigo).toBe('rechazado');
    expect(veredicto.glosa).toBe('monto no cuadra');
  });

  it('el folio con reparo leve queda aceptado con reparos', () => {
    expect(veredictoDelDocumento(conReparos, 39, 8).codigo).toBe('aceptado_con_reparos');
  });

  it('el folio sin mención sigue la suerte del sobre', () => {
    expect(veredictoDelDocumento(conReparos, 39, 9).codigo).toBe('aceptado');
  });

  it('F4.6: si hay un rechazo que no dice de qué boleta es, el folio sin mención NO queda aceptado', () => {
    const conRechazoSinFolio = estadoDeBoletas({
      estadistica: [{ tipo: 39, informados: 3, aceptados: 2, rechazados: 1, reparos: 0 }],
      reparos: [{ tipo: null, folio: null, estado: 'RCH', descripcion: 'firma inválida', errores: [] }],
    });
    expect(veredictoDelDocumento(conRechazoSinFolio, 39, 9).codigo).toBe('en_proceso');
  });

  it('F4.8: un envío repetido no rechaza la boleta', () => {
    expect(veredictoDelDocumento(estadoDeBoletas({ estado: 'RPT' }), 39, 7).codigo).not.toBe('rechazado');
  });

  it('sin veredicto terminal, en proceso', () => {
    expect(veredictoDelDocumento(estadoDeBoletas({ estado: 'REC' }), 39, 7).codigo).toBe('en_proceso');
  });
});

describe('el PDF del documento en el canal propio', () => {
  it('ya no lanza: arma el papel de 80 mm desde el documento timbrado', async () => {
    const factura = armarFacturaDePruebas();
    const adapter = new EmisorPropioDteAdapter({ actual: () => 'certificacion' } as never);

    const pdf = await adapter.obtenerPdf(documentoAceptadoDePruebas(factura), {
      pfx: factura.firma.pfx,
      password: factura.firma.password,
      rutTitular: factura.firma.rutTitular,
    });

    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});

/** F4.3 del ciclo fiscal del 01-12: la factura de un sobre mezclado se consulta una por una. */
describe('veredictoDeLaFactura (QueryEstDte)', () => {
  const con = (estado: string) => ({ estado, glosa: null, codigoDeError: null, glosaDeError: null });

  it.each(['DOK', 'TMD', 'TMC', 'MMD', 'MMC', 'AND', 'ANC', 'FAN'])('%s: el SII lo tiene, quedó aceptado', (estado) => {
    expect(veredictoDeLaFactura(con(estado)).codigo).toBe('aceptado');
  });

  it('DNK: lo tiene con otros datos, aceptado con reparos para que alguien lo mire', () => {
    expect(veredictoDeLaFactura(con('DNK')).codigo).toBe('aceptado_con_reparos');
  });

  it.each(['FAU', 'FNA'])('%s: con el envío ya procesado, no entró: rechazado', (estado) => {
    expect(veredictoDeLaFactura(con(estado))).toMatchObject({ codigo: 'rechazado', estado });
  });

  it.each(['EMP', '-3', '001'])('%s: no es un veredicto del documento, se vuelve a preguntar', (estado) => {
    expect(veredictoDeLaFactura(con(estado)).codigo).toBe('en_proceso');
  });
});
