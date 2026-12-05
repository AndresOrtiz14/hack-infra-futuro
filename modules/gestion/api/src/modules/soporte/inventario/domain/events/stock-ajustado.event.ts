import { DomainEvent } from '@shared/domain/domain-event';
import { CodigoTipoMovimiento } from '../value-objects/tipo-movimiento.vo';
import { CodigoMotivoMovimiento } from '../value-objects/motivo-movimiento.vo';

/**
 * El stock de un producto cambió (entrada, salida o ajuste). Se registra en
 * TODA operación que mueva la cantidad — es el reflejo en eventos de la regla
 * "nunca se toca el stock sin registrar por qué".
 */
export class StockAjustado implements DomainEvent {
  readonly eventName = 'stock.ajustado';
  readonly occurredOn = new Date();

  constructor(
    /** Id del agregado StockProducto. */
    readonly aggregateId: string,
    /** Id del producto (referencia al módulo catálogo). */
    readonly productoId: string,
    /** Delta con signo: positivo suma stock, negativo resta. */
    readonly delta: number,
    readonly tipo: CodigoTipoMovimiento,
    readonly motivo: CodigoMotivoMovimiento,
    /** Cantidad que quedó después del movimiento. */
    readonly cantidadResultante: number,
    /**
     * La referencia del movimiento, si la tiene.
     *
     * Viaja en el evento para que quien reaccione pueda ser idempotente: la
     * receta que descuenta la harina al producir necesita una referencia
     * estable, porque el outbox puede reentregar el mismo evento y sin eso
     * descontaría la harina dos veces.
     */
    readonly referenciaId: string | null = null,
  ) {}
}
