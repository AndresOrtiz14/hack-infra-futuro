import { DomainEvent } from '@shared/domain/domain-event';

/**
 * LA CAJA INSTALADA SUBIÓ UNA VENTA SIN BOLETA (comprobante interno) EN UN
 * NEGOCIO QUE EMITE CON EL SII, SIN LA AUTORIZACIÓN DE UN ADMINISTRADOR
 * (hallazgo H4 de la revisión del hallazgo D, 03-12-2026). En Vender eso pide
 * la clave; la caja la vendió sin internet y ya no se puede deshacer, así que
 * se acepta, pero queda en la bitácora y el administrador recibe un aviso por
 * caja y por día con cuántas fueron y por cuánto.
 *
 * El `aggregateId` es la venta y `occurredOn` la hora en que se hizo: el
 * reintento de la misma subida da el mismo hecho y no se cuenta dos veces.
 */
export class VentaSinBoletaDeLaCajaEvent implements DomainEvent {
  readonly eventName = 'venta.caja-sin-boleta';
  readonly occurredOn: Date;

  constructor(
    /** La venta. */
    readonly aggregateId: string,
    readonly correlativo: number,
    /** La caja instalada que la mandó, si lo dijo; `null` si no. */
    readonly dispositivoId: string | null,
    /** El total de la venta, en pesos. */
    readonly total: number,
    occurredOn: Date,
  ) {
    this.occurredOn = occurredOn;
  }
}
