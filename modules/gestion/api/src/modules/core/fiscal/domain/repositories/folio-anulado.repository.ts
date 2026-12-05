/**
 * EL REGISTRO DE FOLIOS QUEMADOS SIN USO.
 *
 * Un folio anulado NO es una boleta anulada: la anulación del local es una
 * nota de crédito y va en su bloque de tipo 61 del resumen diario. Esto otro
 * es el folio que se consumió y nunca quedó en un documento válido — hoy, por
 * una reemisión (el SII exige folio nuevo al reenviar un caso que ya conoce),
 * por la venta que se anuló tras el rechazo, o porque una caja instalada que
 * se dio por perdida tenía folios apartados sin usar (esos van sin documento).
 *
 * El registro existe para UNA cosa: que el resumen diario (RCOF) del día de la
 * anulación lo declare en `FoliosAnulados`. Confundir las dos anulaciones es
 * el error más común de la industria y descuadra el reporte todos los días.
 *
 * Es un registro, no un agregado: nace en la misma transacción de la
 * reemisión (adapter del documento) y de ahí en adelante solo se lee.
 */
export interface FolioAnulado {
  tipoDte: number;
  folio: number;
  /** El día chileno en que se anuló ('AAAA-MM-DD'): a ese RCOF pertenece. */
  dia: string;
  motivo: string;
  anuladoEn: Date;
}

export abstract class FolioAnuladoRepository {
  /** Para el spec y los flujos sin transacción compartida (in-memory). */
  abstract registrar(anulado: FolioAnulado): Promise<void>;
  /**
   * Lo registra si ese folio no estaba anulado, y dice si lo registró. Es la
   * forma idempotente de `registrar`, para quien reacciona a un evento que
   * puede llegar dos veces (camino rápido y buzón): la segunda vez no es un
   * error, es la misma anulación.
   */
  abstract registrarUnaVez(anulado: FolioAnulado & { dteId?: string }): Promise<boolean>;
  /**
   * Los folios que quemó un documento, del más viejo al más nuevo: cada vez
   * que se volvió a mandar con folio nuevo, el anterior quedó acá. Es lo que
   * le dice al comerciante "el 4567 quedó anulado".
   */
  abstract delDocumento(dteId: string): Promise<number[]>;
  /** Los anulados de un día chileno, para el bloque `FoliosAnulados` del RCOF. */
  abstract delDiaChileno(dia: string): Promise<FolioAnulado[]>;
}
