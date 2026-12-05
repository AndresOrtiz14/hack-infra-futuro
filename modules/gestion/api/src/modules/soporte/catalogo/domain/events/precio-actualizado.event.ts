import { DomainEvent } from '@shared/domain/domain-event';
import { Money } from '@shared/domain/value-objects/money.vo';

/** Cambió el precio base de un producto del catálogo (RN-08). */
export class PrecioActualizado implements DomainEvent {
  readonly eventName = 'producto.precio-actualizado';
  readonly occurredOn = new Date();

  constructor(
    readonly aggregateId: string,
    readonly precioAnterior: Money,
    readonly precioNuevo: Money,
  ) {}
}
