/**
 * Evento de dominio: algo que YA pasó en el negocio, en pasado
 * (ej. 'venta.emitida'). Los agregados los registran con `record()` y la
 * capa de aplicación los publica después de persistir (pullDomainEvents).
 */
export interface DomainEvent {
  /** Nombre estable del evento, en minúsculas con punto: 'venta.emitida'. */
  readonly eventName: string;
  /** Id del agregado que lo originó. */
  readonly aggregateId: string;
  /** Momento en que ocurrió. */
  readonly occurredOn: Date;
}
