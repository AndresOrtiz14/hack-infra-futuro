import { DomainEvent } from './domain-event';
import { Entity } from './entity';

/**
 * Raíz de agregado: única puerta de entrada a su grafo de entidades y
 * responsable de sus invariantes. Registra eventos de dominio que la capa
 * de aplicación publica DESPUÉS de persistir (pullDomainEvents los drena).
 */
export abstract class AggregateRoot<Props> extends Entity<Props> {
  private _domainEvents: DomainEvent[] = [];

  get domainEvents(): ReadonlyArray<DomainEvent> {
    return this._domainEvents;
  }

  protected record(event: DomainEvent): void {
    this._domainEvents.push(event);
  }

  /** Devuelve los eventos pendientes y limpia la lista (publicar-una-vez). */
  pullDomainEvents(): DomainEvent[] {
    const eventos = this._domainEvents;
    this._domainEvents = [];
    return eventos;
  }
}
