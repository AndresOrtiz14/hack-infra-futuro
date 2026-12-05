import { DomainEvent } from '@shared/domain/domain-event';

/** Un encargo que se retira mañana, dicho para el aviso: quién y qué lleva. */
export interface EncargoDeManana {
  cliente: string;
  /** "1 Torta de mil hojas · 12 Empanadas". */
  que: string;
}

/**
 * MAÑANA SE RETIRAN ESTOS ENCARGOS (24-10-2026). El día antes, un aviso en la
 * campana del dueño para que tenga todo listo. Uno por local y por día: el
 * `aggregateId` es `local:día`, la referencia para no avisar dos veces. Es un
 * aviso, no una acción, y al cliente no se le manda nada.
 */
export class EncargosDeMananaEvent implements DomainEvent {
  readonly eventName = 'ventas.encargos-de-manana';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly sucursalId: string,
    readonly local: string,
    /** El día del retiro, 'AAAA-MM-DD'. */
    readonly dia: string,
    readonly encargos: EncargoDeManana[],
    occurredOn: Date,
  ) {
    this.occurredOn = occurredOn;
  }
}
