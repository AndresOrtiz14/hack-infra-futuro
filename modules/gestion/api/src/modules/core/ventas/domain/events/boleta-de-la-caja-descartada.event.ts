import { DomainEvent } from '@shared/domain/domain-event';

/**
 * SE DESCARTÓ UNA BOLETA QUE LA CAJA YA HABÍA IMPRESO (28-11-2026).
 *
 * La caja instalada vendió sin internet, imprimió la boleta con un folio de
 * los que se apartó, y la venta nunca subió: un administrador la descartó con
 * su clave. Ese folio está en el papel del cliente y no llegó ni va a llegar
 * al SII. El evento es para avisarle al dueño, que es quien tiene que
 * anularlo ante el SII. El `aggregateId` es la clave de la venta descartada:
 * la venta nunca existió en el servidor.
 */
export class BoletaDeLaCajaDescartada implements DomainEvent {
  readonly eventName = 'caja.boleta-descartada';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly folio: number,
    readonly dispositivoId: string,
    /** Lo que se cobró, en pesos. */
    readonly total: number,
    /** Cuándo se hizo la venta, según la caja. */
    readonly hechaEn: Date,
    occurredOn: Date,
  ) {
    this.occurredOn = occurredOn;
  }
}
