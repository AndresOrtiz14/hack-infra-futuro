import { DomainEvent } from '@shared/domain/domain-event';

/** Cómo se le devuelve la plata al anular una venta que el SII rechazó. */
export type FormaDevolucionAnulacion = 'efectivo' | 'tarjeta' | 'a_favor';

/**
 * Se anuló un borrador (se descartó) o una venta que el SII rechazó.
 *
 * La rechazada ya se había cobrado y su mercadería ya había salido: por eso
 * lleva cómo se devuelve la plata (`formaDevolucion`) y cuánto (`total`).
 * Inventario repone el stock en el local de la venta; tesorería devuelve la
 * plata por donde se eligió, igual que una nota de crédito. Los eventos viejos
 * no traen esos dos datos: se comportan como antes.
 */
export class ComprobanteAnulado implements DomainEvent {
  readonly eventName = 'comprobante.anulado';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly clienteId: string,
    readonly folio: number,
    /** Solo en la venta rechazada que se anula. `null` en el borrador. */
    readonly formaDevolucion: FormaDevolucionAnulacion | null = null,
    /** Total de la venta en pesos: lo que se devuelve. */
    readonly total: number = 0,
  ) {
    this.occurredOn = new Date();
  }
}
