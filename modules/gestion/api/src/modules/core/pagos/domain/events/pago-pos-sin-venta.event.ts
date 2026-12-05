import { DomainEvent } from '@shared/domain/domain-event';

/**
 * M0-RF6: la máquina aprobó el cobro y, pasado el plazo, la venta no quedó
 * hecha (sigue en borrador o se anuló). Hay plata cobrada sin boleta: el
 * cobro entra a la bandeja y se avisa a los administradores.
 *
 * Sale UNA vez por intento: la marca `sinVentaDesde` del propio intento se
 * guarda con control de versión.
 */
export class PagoPosSinVentaEvent implements DomainEvent {
  readonly eventName = 'pago-pos.cobro-sin-venta';
  readonly aggregateId: string;

  constructor(
    readonly intentoId: string,
    readonly ventaId: string,
    readonly terminalId: string,
    readonly sucursalId: string | null,
    readonly monto: number,
    readonly aprobadoEn: Date,
    readonly occurredOn: Date,
    /** Por qué la venta no quedó hecha, para el aviso y la bandeja. */
    readonly motivo: string,
  ) {
    this.aggregateId = intentoId;
  }
}
