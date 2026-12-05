import { DomainEvent } from '@shared/domain/domain-event';

/**
 * Un remito emitido quedó respaldado por una venta (factura). Cierra el ciclo
 * feliz del remito: ya no aparece entre los pendientes de facturar y deja de
 * ser anulable.
 */
export class RemitoFacturado implements DomainEvent {
  readonly eventName = 'remito.facturado';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    /** Id de la venta del módulo ventas que lo facturó (referencia por id). */
    readonly ventaId: string,
    readonly numero: number,
  ) {
    this.occurredOn = new Date();
  }
}
