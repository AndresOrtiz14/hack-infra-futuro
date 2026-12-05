/**
 * LO QUE EL PAPEL NECESITA SABER DEL DOCUMENTO TRIBUTARIO.
 *
 * Es un puerto y no una llamada directa a fiscal por la misma razón que
 * `EmisorComprobantePort`: ventas no depende de fiscal, depende de un contrato
 * que fiscal cumple (ver `FiscalConsultaPublicaAdapter`).
 *
 * Son cuatro cosas y van juntas porque se usan juntas, en el mismo papel:
 *
 *  - **El código del SII** es lo que deja escribir el nombre del documento en
 *    palabras ("BOLETA ELECTRÓNICA"), que es como el SII pide titularlo.
 *  - **El folio** es el número del documento, y es lo que hace que el papel sea
 *    la representación impresa y no un comprobante de cortesía.
 *  - **El timbre** se dibuja cuando existe. Imprimirlo es opcional desde 2026.
 *  - **La dirección de consulta** es la leyenda que el SII pide debajo del
 *    timbre, para que el comprador pueda verificar lo que recibió.
 *
 * VIENEN DEL MISMO RELOJ A PROPÓSITO: los cuatro salen del documento, que ya
 * existe apenas se emite la venta. Tomar el folio de otra parte es lo que hacía
 * que el papel se titulara "BOLETA ELECTRÓNICA" y dos renglones más abajo se
 * declarara de cortesía.
 */
export interface DocumentoParaElPapel {
  /**
   * Código del SII del documento: 39 boleta, 41 boleta exenta, 33 factura,
   * 34 factura exenta. Sin él el papel no sabe cómo se llama lo que imprime.
   */
  tipoDte: number;
  /**
   * EL FOLIO QUE LLEVA EL PAPEL, el mismo que fiscal asignó al emitir.
   *
   * No es `folio` de la venta, que recién se llena cuando el SII acepta el
   * documento, media hora después o más (ver `FolioAsignadoVentaPort`). En ese
   * rato el papel se imprime igual y el cliente se lo lleva, así que el número
   * tiene que salir de acá.
   *
   * `null` cuando el SII RECHAZÓ el documento: el folio sigue ahí, pero ese
   * papel no es la boleta de nadie y no puede declararse representación impresa.
   */
  folio: number | null;
  /** La página pública donde el comprador ve su documento. */
  url: string;
  /**
   * El `<TED>` tal como quedó en el XML firmado, para dibujarlo como PDF417.
   *
   * `null` si el documento todavía no está firmado. Pasa entre que la venta se
   * emite y el manejador arma el DTE: son segundos, pero existen.
   */
  ted: string | null;
  /**
   * La dirección y la comuna que lleva el documento: las del local que vendió,
   * o las del negocio si el local no las tenía. Opcional: sin ella el papel va
   * con la dirección del negocio, como antes del 24-10-2026.
   */
  origen?: { direccion: string; comuna: string };
}

export abstract class ConsultaPublicaDtePort {
  /**
   * `null` si la venta todavía no tiene documento con folio.
   *
   * Devolver `null` es lo correcto y no un error: el comprobante interno nunca
   * va a tener uno. Un enlace que lleva a una página vacía, o un papel que se
   * declara representación impresa sin serlo, son peores que no imprimir nada.
   */
  abstract paraComprobante(comprobanteId: string): Promise<DocumentoParaElPapel | null>;
}
