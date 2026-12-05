import { DomainEvent } from '@shared/domain/domain-event';

/**
 * Puerto de publicación de eventos de dominio. La capa de aplicación drena
 * los eventos del agregado con `pullDomainEvents()` y los publica por acá
 * DESPUÉS de persistir (nunca antes: solo se publica lo que quedó guardado).
 * La implementación (infrastructure) decide el transporte; en v1 es en-proceso
 * (ver NOTES N1: sin bus/broker entre agregados).
 */
export abstract class EventPublisher {
  abstract publish(events: ReadonlyArray<DomainEvent>): Promise<void>;
}
