import { DomainEvent } from '@shared/domain/domain-event';

export class CompraAnulada implements DomainEvent {
  readonly eventName = 'compra.anulada';
  readonly occurredOn = new Date();

  constructor(
    public readonly aggregateId: string,
    public readonly lineas: Array<{ productoId: string; cantidad: number }>
  ) {}
}
