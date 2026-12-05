import { armarFacturaDePruebas, RECEPTOR_DE_PRUEBAS } from '../factura-de-pruebas';
import { armarEnvioDeIntercambio, nombreDelIntercambio } from './intercambio-xml.builder';
import { leerEnvioDte } from './envio-dte.lector';
import { dictaminarEnvio } from './dictamen-del-intercambio';
import { RECEPCION_DEL_DTE, RECEPCION_DEL_ENVIO } from './respuesta-dte-xml.builder';
import { construirSetDte, RUT_DEL_SII } from './sobre-xml.builder';

/**
 * EL SOBRE QUE LE LLEGA AL CLIENTE.
 *
 * La mejor prueba que hay a mano de que el cliente lo puede leer es leerlo con
 * nuestro propio lector de intercambio, el que contesta las facturas que le
 * llegan al comerciante de sus proveedores: es el otro lado del mismo trámite.
 */
describe('El sobre de intercambio para el cliente', () => {
  const factura = armarFacturaDePruebas();
  const MOMENTO = new Date(2026, 9, 19, 12, 5, 0);

  function armar(): string {
    return armarEnvioDeIntercambio({
      xmlDte: factura.xmlFirmado,
      tipoDte: 33,
      rutEmisor: factura.datos.emisor.rut,
      rutEnvia: factura.firma.rutTitular,
      rutReceptor: RECEPTOR_DE_PRUEBAS.rut,
      fechaResolucion: factura.datos.emisor.fechaResolucion,
      numeroResolucion: factura.datos.emisor.numeroResolucion,
      credenciales: factura.credenciales,
      momento: MOMENTO,
    });
  }

  it('va dirigido al cliente, no al SII', () => {
    const envio = leerEnvioDte(armar());

    expect(envio.rutReceptor).toBe(RECEPTOR_DE_PRUEBAS.rut);
    expect(envio.rutEmisor).toBe('76192083-9');
  });

  it('el cliente lo recibe conforme: viene a su nombre y se puede leer entero', () => {
    const envio = leerEnvioDte(armar());

    const dictamen = dictaminarEnvio(envio, {
      rutPropio: RECEPTOR_DE_PRUEBAS.rut,
      esquemaValido: true,
      firmaValida: true,
      yaRecibido: false,
    });

    expect(dictamen.estadoDelEnvio).toBe(RECEPCION_DEL_ENVIO.CONFORME);
    expect(dictamen.documentos).toEqual([
      expect.objectContaining({ tipoDte: 33, folio: 10, montoTotal: 1999, estado: RECEPCION_DEL_DTE.RECIBIDO }),
    ]);
  });

  it('el documento va adentro tal como se firmó al emitirlo, sin tocarle un byte', () => {
    const sobre = armar();
    const sinDeclaracion = factura.xmlFirmado.replace(/^<\?xml[^?]*\?>\r?\n?/, '');

    expect(sobre).toContain(sinDeclaracion);
    expect(sobre.startsWith('<?xml version="1.0" encoding="ISO-8859-1"?>')).toBe(true);
    expect(sobre).toContain('<EnvioDTE ');
    expect(sobre).toContain('<Signature');
  });

  it('el sobre que va al SII sigue dirigido al SII', () => {
    const setDte = construirSetDte({
      rutEmisor: '76192083-9',
      rutEnvia: '11111111-1',
      fechaResolucion: '2014-08-22',
      numeroResolucion: 80,
      documentos: ['<DTE/>'],
      tipoDte: 33,
      esBoleta: false,
      id: 'SetDoc',
      momento: MOMENTO,
    });

    expect(setDte).toContain(`<RutReceptor>${RUT_DEL_SII}</RutReceptor>`);
  });

  it('el archivo se llama con el RUT, el tipo y el folio', () => {
    expect(nombreDelIntercambio('76.192.083-9', 33, 10)).toBe('EnvioDTE_76192083-9_33_10.xml');
  });
});
