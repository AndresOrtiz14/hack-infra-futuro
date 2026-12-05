import { CredencialesDeFirma, firmarElemento } from './xmldsig.firmador';
import { construirSetDte, envolverSetDte, ESPACIOS_DE_NOMBRES_DEL_SOBRE } from './sobre-xml.builder';

/**
 * EL SOBRE QUE SE LE MANDA AL CLIENTE, no al SII.
 *
 * La factura electrónica no se entrega imprimiéndola: la ley obliga al emisor a
 * mandarle al receptor el XML del documento, dentro de un sobre `EnvioDTE`
 * firmado, a la casilla de intercambio que el receptor declaró ante el SII.
 * Es el mismo archivo que le llega al comerciante cuando un proveedor le
 * factura, y que `ResponderIntercambioService` lee del otro lado.
 *
 * NO ES OTRA FIRMA NI OTRO DOCUMENTO. El `<DTE>` va tal como quedó firmado al
 * emitirlo (el mismo que recibió el SII, byte a byte), y el sobre se arma y se
 * firma con las mismas piezas que el sobre del SII. Lo único distinto es la
 * carátula: el receptor es el cliente, no el SII.
 *
 * Un documento por sobre: cada factura sale en su propio correo, y así el
 * receptor puede contestar cada una por separado.
 */
export interface PartesDelIntercambio {
  /** El `<DTE>` firmado, como se guardó al emitir. Puede traer su declaración XML. */
  xmlDte: string;
  tipoDte: number;
  rutEmisor: string;
  /** El dueño del certificado (en una sociedad, el representante legal). */
  rutEnvia: string;
  /** El cliente: el receptor del documento. */
  rutReceptor: string;
  fechaResolucion: string;
  numeroResolucion: number;
  credenciales: CredencialesDeFirma;
  momento: Date;
}

export function armarEnvioDeIntercambio(partes: PartesDelIntercambio): string {
  const setDte = construirSetDte({
    rutEmisor: partes.rutEmisor,
    rutEnvia: partes.rutEnvia,
    rutReceptor: partes.rutReceptor,
    fechaResolucion: partes.fechaResolucion,
    numeroResolucion: partes.numeroResolucion,
    documentos: [sinDeclaracion(partes.xmlDte)],
    tipoDte: partes.tipoDte,
    esBoleta: false,
    id: 'SetDoc',
    momento: partes.momento,
  });
  const firma = firmarElemento(setDte, 'SetDoc', partes.credenciales, ESPACIOS_DE_NOMBRES_DEL_SOBRE);
  return envolverSetDte(setDte, firma, false);
}

/** El nombre del archivo, como lo nombran los emisores: `EnvioDTE_<rut>_<tipo>_<folio>.xml`. */
export function nombreDelIntercambio(rutEmisor: string, tipoDte: number, folio: number): string {
  return `EnvioDTE_${rutEmisor.replace(/\./g, '')}_${tipoDte}_${folio}.xml`;
}

/** Igual que en el sobre del SII: un XML no admite dos declaraciones. */
function sinDeclaracion(xml: string): string {
  return xml.replace(/^<\?xml[^?]*\?>\r?\n?/, '');
}
