import { DomainEvent } from '@shared/domain/domain-event';

/**
 * LA CAJA INSTALADA SUBIÓ UNA VENTA FIADA DE QUIEN NO TIENE EL PERMISO DE FIADO
 * (recorrido del día completo, 02-12-2026).
 *
 * En el mostrador esa venta se rechaza (`FIADO_NO_OTORGADO`). La de la caja
 * instalada ya se hizo, a veces sin internet, y no se puede deshacer: se
 * acepta, como la boleta bajo la lista (R2.4) y la venta sin boleta (H4), y
 * esto la deja en la bitácora y le avisa al administrador. Quién la subió lo
 * pone la bitácora, con la sesión.
 */
export class VentaFiadaSinPermiso implements DomainEvent {
  readonly eventName = 'venta.fiada-sin-permiso';
  readonly occurredOn: Date;

  constructor(
    /** La venta. */
    readonly aggregateId: string,
    readonly clienteId: string,
    readonly tipoDocumento: string,
    /** El número interno de la venta. */
    readonly folio: number,
    /** En pesos. */
    readonly total: number,
  ) {
    this.occurredOn = new Date();
  }
}
