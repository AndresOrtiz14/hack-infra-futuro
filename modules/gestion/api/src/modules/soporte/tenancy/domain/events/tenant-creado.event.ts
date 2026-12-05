import { DomainEvent } from '@shared/domain/domain-event';

/** Un tenant nuevo nació (en trial). Dispara el aprovisionamiento posterior. */
export class TenantCreado implements DomainEvent {
  readonly eventName = 'tenant.creado';
  readonly occurredOn = new Date();

  constructor(
    readonly aggregateId: string,
    readonly nombre: string,
    readonly subdominio: string,
    readonly rubro: string,
    readonly trialHasta: Date,
  ) {}
}
