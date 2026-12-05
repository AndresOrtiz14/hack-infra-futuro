import { armarCertificadoDePruebas } from '../certificado-de-pruebas';
import { armarCafDePruebas } from '../caf-de-pruebas';
import { SetDePruebasBoletaAdapter } from './set-de-pruebas-boleta.adapter';
import { EmisorFiscal } from '../../../domain/datos-dte-origen';

const RUT_DEL_NEGOCIO = '76086428-5';

const EMISOR: EmisorFiscal = {
  rut: RUT_DEL_NEGOCIO,
  razonSocial: 'ALMACEN LA ESQUINA SPA',
  giro: 'VENTA AL POR MENOR EN ALMACENES',
  actividadEconomica: [472101],
  direccionOrigen: 'PELANTARO 1042',
  comunaOrigen: 'TOME',
  // Los de producción: el adapter los tiene que cambiar por los de certificación.
  fechaResolucion: '2014-10-21',
  numeroResolucion: 99,
  codigoSucursalSii: '12345',
};

/** Las respuestas del canal viejo, con la forma que contestó maullin de verdad. */
const SEMILLA =
  '<ns1:getSeedReturn>&lt;SII:RESPUESTA&gt;&lt;SII:RESP_BODY&gt;&lt;SEMILLA&gt;166330943224&lt;/SEMILLA&gt;' +
  '&lt;/SII:RESP_BODY&gt;&lt;SII:RESP_HDR&gt;&lt;ESTADO&gt;00&lt;/ESTADO&gt;&lt;/SII:RESP_HDR&gt;&lt;/SII:RESPUESTA&gt;</ns1:getSeedReturn>';
const TOKEN =
  '<ns1:getTokenReturn>&lt;SII:RESPUESTA&gt;&lt;SII:RESP_BODY&gt;&lt;TOKEN&gt;TOKENDEPRUEBA&lt;/TOKEN&gt;' +
  '&lt;/SII:RESP_BODY&gt;&lt;SII:RESP_HDR&gt;&lt;ESTADO&gt;00&lt;/ESTADO&gt;&lt;/SII:RESP_HDR&gt;&lt;/SII:RESPUESTA&gt;</ns1:getTokenReturn>';
const RECIBIDO =
  '<?xml version="1.0" ?><RECEPCIONDTE><STATUS>0</STATUS><TRACKID>0258278896</TRACKID></RECEPCIONDTE>';
const PROCESADO =
  '<getEstUpReturn>&lt;SII:RESPUESTA&gt;&lt;SII:RESP_HDR&gt;&lt;TRACKID&gt;0258278896&lt;/TRACKID&gt;' +
  '&lt;ESTADO&gt;EPR&lt;/ESTADO&gt;&lt;GLOSA&gt;Envio Procesado&lt;/GLOSA&gt;&lt;/SII:RESP_HDR&gt;' +
  '&lt;SII:RESP_BODY&gt;&lt;INFORMADOS&gt;5&lt;/INFORMADOS&gt;&lt;ACEPTADOS&gt;5&lt;/ACEPTADOS&gt;' +
  '&lt;RECHAZADOS&gt;0&lt;/RECHAZADOS&gt;&lt;REPAROS&gt;0&lt;/REPAROS&gt;&lt;/SII:RESP_BODY&gt;&lt;/SII:RESPUESTA&gt;</getEstUpReturn>';

interface Pedido {
  url: string;
  cuerpo: string;
}

/** Un SII de mentira que anota cada pedido y contesta según la dirección. */
function siiDeMentira(): { pedidos: Pedido[] } {
  const pedidos: Pedido[] = [];
  jest.spyOn(global, 'fetch').mockImplementation((entrada, init) => {
    const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
    const cuerpo = Buffer.isBuffer(init?.body)
      ? init.body.toString('latin1')
      : init?.body instanceof Uint8Array
        ? Buffer.from(init.body).toString('latin1')
        : typeof init?.body === 'string'
          ? init.body
          : '';
    pedidos.push({ url, cuerpo });
    const respuesta = url.includes('CrSeed')
      ? SEMILLA
      : url.includes('GetTokenFromSeed')
        ? TOKEN
        : url.includes('QueryEstUp')
          ? PROCESADO
          : RECIBIDO;
    return Promise.resolve(new Response(respuesta, { status: 200 }));
  });
  return { pedidos };
}

describe('SetDePruebasBoletaAdapter, contra un SII de mentira', () => {
  const certificado = armarCertificadoDePruebas({ rut: '11111111-1', nombre: 'Firmante de Pruebas' });
  const firma = { pfx: certificado.pfx, password: certificado.password, rutTitular: '11111111-1' };
  const caf = armarCafDePruebas({ rutEmisor: RUT_DEL_NEGOCIO, razonSocial: EMISOR.razonSocial, tipoDte: 39, desde: 1, hasta: 20 });

  afterEach(() => jest.restoreAllMocks());

  it('manda TODO al ambiente de pruebas (maullin), nunca a producción', async () => {
    const { pedidos } = siiDeMentira();

    const { trackId } = await new SetDePruebasBoletaAdapter().emitir({
      emisor: EMISOR,
      fechaResolucion: '2026-09-10',
      dia: '2026-09-18',
      cafXml: caf.xml,
      primerFolio: 11,
      firma,
    });

    expect(trackId).toBe('0258278896');
    expect(pedidos.length).toBeGreaterThan(0);
    for (const { url } of pedidos) {
      expect(new URL(url).hostname).toBe('maullin.sii.cl');
    }
  });

  it('va por el canal viejo (DTEUpload), que es el que lee el revisor del set', async () => {
    const { pedidos } = siiDeMentira();

    await new SetDePruebasBoletaAdapter().emitir({
      emisor: EMISOR,
      fechaResolucion: '2026-09-10',
      dia: '2026-09-18',
      cafXml: caf.xml,
      primerFolio: 11,
      firma,
    });

    const subida = pedidos.find(({ url }) => url.includes('DTEUpload'));
    expect(subida?.url).toBe('https://maullin.sii.cl/cgi_dte/UPL/DTEUpload');
  });

  it('arma las cinco boletas con los folios que tocan, sin resolución y con el día chileno', async () => {
    const { pedidos } = siiDeMentira();

    await new SetDePruebasBoletaAdapter().emitir({
      emisor: EMISOR,
      fechaResolucion: '2026-09-10',
      dia: '2026-09-18',
      cafXml: caf.xml,
      primerFolio: 11,
      firma,
    });

    const sobre = pedidos.find(({ url }) => url.includes('DTEUpload'))!.cuerpo;
    const folios = [...sobre.matchAll(/<Folio>(\d+)<\/Folio>/g)].map((m) => Number(m[1]));
    expect(folios).toEqual([11, 12, 13, 14, 15]);
    expect(sobre).toContain(`<RUTEmisor>${RUT_DEL_NEGOCIO}</RUTEmisor>`);
    // En certificación no hay resolución: número 0 y el día de la postulación.
    expect(sobre).toContain('<FchResol>2026-09-10</FchResol>');
    expect(sobre).toContain('<NroResol>0</NroResol>');
    expect(sobre).not.toContain('<NroResol>99</NroResol>');
    expect(sobre.match(/<FchEmis>2026-09-18<\/FchEmis>/g)).toHaveLength(5);
    // Cada caso referencia el set, como pide el SII.
    for (const caso of [1, 2, 3, 4, 5]) {
      expect(sobre).toContain(`CASO-${caso}`);
    }
  });

  it('pregunta por el envío en el ambiente de pruebas y trae lo que contó el SII', async () => {
    const { pedidos } = siiDeMentira();

    const estado = await new SetDePruebasBoletaAdapter().consultar(RUT_DEL_NEGOCIO, '0258278896', firma);

    expect(estado).toEqual({ estado: 'EPR', glosa: 'Envio Procesado', aceptados: 5, rechazados: 0, reparos: 0 });
    expect(pedidos.some(({ url }) => url === 'https://maullin.sii.cl/DTEWS/QueryEstUp.jws')).toBe(true);
  });

  it('el reporte de folios declara los usados y los anulados, también en maullin', async () => {
    const { pedidos } = siiDeMentira();

    await new SetDePruebasBoletaAdapter().enviarReporte({
      emisor: EMISOR,
      fechaResolucion: '2026-09-10',
      dia: '2026-09-18',
      emitidos: [6, 7, 8, 9, 10],
      anulados: [1, 2, 3, 4, 5],
      secuencia: 1,
      firma,
    });

    const reporte = pedidos.find(({ url }) => url.includes('DTEUpload'))!;
    expect(new URL(reporte.url).hostname).toBe('maullin.sii.cl');
    expect(reporte.cuerpo).toContain('<FchResol>2026-09-10</FchResol>');
    expect(reporte.cuerpo).toContain('<FchInicio>2026-09-18</FchInicio>');
  });
});
