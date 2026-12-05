export interface FolioImpresoPorLaCaja {
  ventaId: string;
  /** La caja instalada que imprimió la boleta. */
  dispositivoId: string;
  /** Con al menos un renglón con IVA; si todo es exento la boleta es exenta. */
  afecta: boolean;
  folio: number;
}

/**
 * EL FOLIO QUE LA CAJA INSTALADA YA IMPRIMIÓ EN LA BOLETA (30-10-2026).
 *
 * La caja vende sin internet con folios que se apartó antes, y al subir la
 * venta dice cuál usó. Los folios son de fiscal; ventas solo los anota por
 * este puerto, ANTES de emitir, para que un folio que no vale rechace la venta
 * sin gastar un número de la secuencia.
 */
export abstract class FolioDeLaCajaPort {
  /**
   * Anota el folio en la venta. Lanza un error de negocio, con el motivo
   * escrito para una persona, si el folio no es de esa caja, ya lo usó otra
   * venta, o la venta ya tenía otro. El reintento con el mismo folio no hace nada.
   */
  abstract anotar(folio: FolioImpresoPorLaCaja): Promise<void>;
}
