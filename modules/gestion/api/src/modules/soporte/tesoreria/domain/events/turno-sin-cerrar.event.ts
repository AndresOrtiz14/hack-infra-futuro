import { DomainEvent } from '@shared/domain/domain-event';

/**
 * C5-RF2: pasó la hora de cierre del local (más 30 minutos) y el turno sigue
 * abierto. Es un AVISO, no una acción: nadie cierra la caja sola.
 */
export class TurnoSinCerrarEvent implements DomainEvent {
  readonly eventName = 'caja.turno-sin-cerrar';
  readonly occurredOn: Date;

  constructor(
    /** El cierre abierto (el turno). Es la referencia para no avisar dos veces. */
    readonly aggregateId: string,
    readonly sucursalId: string,
    readonly local: string,
    /** "HH:MM" configurada del local. */
    readonly horaDeCierre: string,
    /** "HH:MM" chilena del momento del aviso. */
    readonly horaActual: string,
    occurredOn: Date,
  ) {
    this.occurredOn = occurredOn;
  }
}
