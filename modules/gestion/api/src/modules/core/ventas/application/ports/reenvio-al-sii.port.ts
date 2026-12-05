/** Los datos del cliente como van en el documento del SII. */
export interface ReceptorParaElSii {
  rut: string;
  razonSocial: string | null;
  giro: string | null;
  direccion: string | null;
  comuna: string | null;
  ciudad: string | null;
}

export interface ResultadoDelReenvio {
  /** El folio con que sale ahora. */
  folioNuevo: number;
  /** El que quedó quemado por el rechazo. */
  folioAnulado: number;
}

/**
 * VOLVER A MANDAR AL SII EL DOCUMENTO DE UNA VENTA QUE RECHAZÓ, con folio
 * nuevo. Lo hace fiscal; ventas lo pide por su propio contrato (mismo trato
 * que `EstadoSiiVentaPort`).
 *
 * Es una llamada y no un evento a propósito: la persona que apretó "Volver a
 * enviar" tiene que saber AHÍ si salió o por qué no (se acabaron los folios),
 * y un evento la dejaba con la venta marcada como enviada y el documento
 * todavía rechazado, sin botón para reintentar.
 *
 * Lanza `VentaSinDocumentoAnteElSiiException` si la venta no tiene documento,
 * `VentaYaReenviadaException` si otro reenvío de la misma venta ganó, y deja
 * pasar el "no quedan folios" de fiscal tal cual (su mensaje dice qué hacer).
 */
export abstract class ReenvioAlSiiPort {
  abstract reenviar(ventaId: string, receptor: ReceptorParaElSii | null): Promise<ResultadoDelReenvio>;
}
