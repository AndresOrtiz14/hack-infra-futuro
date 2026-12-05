import { DomainEvent } from '@shared/domain/domain-event';

/**
 * El buzón se rindió con un evento: agotó el tope de intentos, o el handler
 * lanzó un `ErrorDefinitivoDeEvento`. Lo escucha el módulo de notificaciones
 * para que el fracaso aparezca en la campana en vez de quedar enterrado en la
 * columna `last_error` de una tabla que nadie abre (el incidente del 23-08:
 * 15 cobros reintentando en silencio).
 *
 * Se despacha por el camino rápido (best-effort, `publish()`), NUNCA por el
 * propio outbox: encolar el fracaso en la cola que acaba de fracasar sería
 * fabricar la recursión del mismo problema. Si el aviso se pierde, la bandeja
 * de fracasados (`GET /outbox/fracasados`) sigue siendo la fuente de verdad.
 */
export class EventoDeOutboxFracasadoEvent implements DomainEvent {
  readonly eventName = 'outbox.evento-fracasado';
  readonly occurredOn: Date;

  constructor(
    /** Id de la FILA del outbox (no del agregado): es la referencia estable del fracaso. */
    readonly aggregateId: string,
    /** Nombre del evento de negocio que no se pudo entregar (ej. 'cobro.registrado'). */
    readonly eventoOriginal: string,
    /** El último error, escrito para la persona que mira la campana. */
    readonly motivo: string,
    readonly intentos: number,
    /**
     * El `code` del error de negocio que lo hizo fracasar (`SIN_CAF_VIGENTE`,
     * `REFERENCIA_DTE_NO_RESUELTA`...), o `null` si no traía (un error de la
     * base, o el proceso que se cayó sin anotar el error). Con él, el aviso
     * dice qué hacer sin adivinar por el texto del motivo (R1.6, 02-12-2026).
     */
    readonly codigo: string | null = null,
  ) {
    this.occurredOn = new Date();
  }
}
