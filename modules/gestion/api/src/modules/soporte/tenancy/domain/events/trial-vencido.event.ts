import { DomainEvent } from '@shared/domain/domain-event';

/**
 * El trial del tenant venció y pasó a solo lectura. El trial NO borra datos:
 * los consumidores notifican/limitan acceso, nunca destruyen información.
 */
export class TrialVencido implements DomainEvent {
  readonly eventName = 'tenant.trial-vencido';
  readonly occurredOn = new Date();

  constructor(
    readonly aggregateId: string,
    readonly trialHasta: Date,
  ) {}
}
