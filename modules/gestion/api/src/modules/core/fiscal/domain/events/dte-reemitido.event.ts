import { DomainEvent } from '@shared/domain/domain-event';

/**
 * UN DOCUMENTO QUE EL SII RECHAZÓ VOLVIÓ A SALIR, CON FOLIO NUEVO.
 *
 * El folio anterior quedó quemado (va al registro de anulados) y el documento
 * vuelve a la cola de sobres. Lo escucha ventas para que la venta deje de
 * estar "rechazada": si no, la respuesta del SII al reenvío llegaba a una
 * venta que ya no estaba esperando nada y se perdía, y la venta quedaba
 * rechazada para siempre aunque el SII la hubiera aceptado.
 */
export class DteReemitido implements DomainEvent {
  readonly eventName = 'dte.reemitido';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    /** Id del documento comercial de origen (venta, NC, ND). */
    readonly documentoOrigenId: string,
    readonly tipoDte: number,
    /** El folio con que sale ahora. */
    readonly folio: number,
    /** El que quedó quemado. */
    readonly folioAnulado: number,
    /** Si salió con los datos del cliente corregidos, o igual que antes. */
    readonly receptorCorregido: boolean,
  ) {
    this.occurredOn = new Date();
  }
}
