import { DomainEvent } from '@shared/domain/domain-event';

/**
 * UNA VENTA QUE EL SII RECHAZÓ SE VOLVIÓ A MANDAR, con o sin los datos del
 * cliente corregidos.
 *
 * NO es `comprobante.emitido` a propósito: la venta ya ocurrió y ya se cobró.
 * Si fuera el mismo evento, inventario volvería a descontar el stock y
 * tesorería volvería a cargar la cuenta del cliente. Lo que cambia es solo el
 * documento ante el SII, y eso ya lo hizo fiscal antes de que esto se
 * publicara. Lo escucha la bitácora.
 */
export class ComprobanteReenviado implements DomainEvent {
  readonly eventName = 'comprobante.reenviado';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly clienteId: string,
    readonly tipoDocumento: string,
    /** El número interno de la venta (el mismo `folio` de `comprobante.anulado`). */
    readonly folio: number,
    /** Si se corrigieron los datos del cliente o se mandó igual que antes. */
    readonly conCambios: boolean,
  ) {
    this.occurredOn = new Date();
  }
}
