import { DomainEvent } from '@shared/domain/domain-event';

/** Un CAF asignó su siguiente folio a un DTE (consumo secuencial, RN-06). */
export class FolioAsignado implements DomainEvent {
  readonly eventName = 'caf.folio_asignado';
  readonly occurredOn: Date;

  constructor(
    /** Id del CAF que asignó el folio. */
    readonly aggregateId: string,
    readonly tipoDte: number,
    readonly folio: number,
    /** Folios que quedan disponibles en el CAF tras esta asignación. */
    readonly foliosDisponibles: number,
  ) {
    this.occurredOn = new Date();
  }
}
