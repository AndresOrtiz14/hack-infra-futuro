import { DomainEvent } from '@shared/domain/domain-event';
import { Money } from '@shared/domain/value-objects/money.vo';

/** De dónde salió el costo nuevo. */
export type OrigenDelCosto =
  | 'manual'
  | 'compra'
  | 'importacion'
  /** Se anuló la compra que lo había movido, y volvió al costo de antes. */
  | 'anulacion'
  /** Lo calculó la receta al guardarla: la suma de sus insumos. */
  | 'receta'
  /** Lo bajó una nota de crédito del proveedor (devolución o rebaja de precio). */
  | 'nota_credito'
  /** Se juntó otra ficha como presentación de esta y su stock entró valorizado a su costo. */
  | 'juntar';

/**
 * Cambió lo que le cuesta al negocio una unidad de este producto.
 *
 * Nació cuando el costo dejó de escribirse solo a mano. Mientras el único modo
 * de cambiarlo era que alguien lo tipeara, no hacía falta anotar nada: el que
 * lo cambió sabía que lo cambió. Desde que una compra lo recalcula sola, el
 * costo se mueve sin que nadie lo toque, y un número que se mueve solo y no
 * deja rastro es exactamente lo que hace que el dueño deje de creerle al
 * sistema.
 *
 * `origen` es lo que hace útil el rastro: "lo cambié yo" y "lo cambió la
 * factura del martes" son dos respuestas distintas a la misma pregunta.
 */
export class CostoActualizado implements DomainEvent {
  readonly eventName = 'producto.costo-actualizado';
  readonly occurredOn = new Date();

  constructor(
    readonly aggregateId: string,
    /** `null` cuando el producto no tenía costo cargado: esta es la primera vez. */
    readonly costoAnterior: Money | null,
    readonly costoNuevo: Money,
    readonly origen: OrigenDelCosto,
    /**
     * `true` cuando quien cambió el costo ya escribió su renglón del historial
     * en la misma transacción (la compra, su anulación, la nota de crédito).
     * El que escribe el historial lo salta; los demás lo leen igual: el costo
     * cambió (29-11-2026, para que las recetas que lo usan se recosteen).
     */
    readonly historialEscrito: boolean = false,
  ) {}
}
