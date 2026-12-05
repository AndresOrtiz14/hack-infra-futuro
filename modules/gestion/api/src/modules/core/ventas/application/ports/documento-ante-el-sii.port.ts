/** El documento que la venta tiene AHORA ante el SII: su folio y su estado. */
export interface DocumentoActualAnteElSii {
  folio: number | null;
  /** El estado interno del documento: timbrado, enviado, aceptado, rechazado... */
  estado: string;
}

/**
 * PARA NO CREERLE A UN VEREDICTO VIEJO.
 *
 * Cada evento del SII corre dos veces (camino rápido y buzón), y el buzón
 * puede entregarlo tarde. Con el reenvío eso dejó de ser inofensivo: un
 * rechazo viejo entregado después de volver a mandar la venta la rechazaba de
 * nuevo, y un reenvío viejo entregado después de un rechazo nuevo la dejaba
 * "esperando" con el documento rechazado y sin botones. Lo que decide es el
 * documento de ahora, que lo sabe fiscal.
 */
export abstract class DocumentoAnteElSiiPort {
  abstract actual(ventaId: string): Promise<DocumentoActualAnteElSii | null>;
}
