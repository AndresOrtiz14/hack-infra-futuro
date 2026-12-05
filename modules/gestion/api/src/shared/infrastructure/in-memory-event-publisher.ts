import { DomainEvent } from '@shared/domain/domain-event';
import { EventPublisher } from '@shared/application/event-publisher';

/**
 * Publicador en memoria: acumula los eventos publicados en un arreglo.
 * Sirve como implementación trivial en-proceso para v1 y como doble de test
 * (los casos de uso se verifican mirando `publicados`). No despacha a ningún
 * suscriptor: el cableado a handlers se hará cuando exista el contenedor Nest.
 */
export class InMemoryEventPublisher implements EventPublisher {
  private readonly _publicados: DomainEvent[] = [];

  async publish(events: ReadonlyArray<DomainEvent>): Promise<void> {
    this._publicados.push(...events);
  }

  /** Eventos publicados hasta ahora, en orden. */
  get publicados(): ReadonlyArray<DomainEvent> {
    return this._publicados;
  }

  /** Nombres de los eventos publicados (atajo para asserts). */
  get nombres(): string[] {
    return this._publicados.map((e) => e.eventName);
  }

  limpiar(): void {
    this._publicados.length = 0;
  }
}
