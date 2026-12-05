import { DomainEvent } from '@shared/domain/domain-event';

/**
 * El SII rechazó un DTE. El documento no tiene validez fiscal: hay que emitir
 * uno NUEVO (folio nuevo) — un rechazado no se reintenta (RN-21). La capa de
 * aplicación reacciona alertando al usuario.
 */
export class DteRechazado implements DomainEvent {
  readonly eventName = 'dte.rechazado';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly documentoOrigenId: string,
    readonly tipoDte: number,
    readonly folio: number,
    /** Glosa del SII con el motivo del rechazo, si vino. */
    readonly glosa: string | null,
    /**
     * El sobre en que viajó. Cuando el SII rechaza un sobre entero llegan
     * tantos rechazos como boletas traía, y el aviso al comerciante tiene que
     * ser UNO: se agrupa por esto.
     */
    readonly sobreId: string | null = null,
  ) {
    this.occurredOn = new Date();
  }
}
