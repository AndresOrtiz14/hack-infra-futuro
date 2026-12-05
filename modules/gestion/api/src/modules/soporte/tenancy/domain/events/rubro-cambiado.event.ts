import { DomainEvent } from '@shared/domain/domain-event';

/**
 * El tenant cambió de rubro. Quien lo consume reaplica el preset sobre la
 * ConfiguracionTenant (terminología, módulos y colores del rubro nuevo).
 */
export class RubroCambiado implements DomainEvent {
  readonly eventName = 'tenant.rubro-cambiado';
  readonly occurredOn = new Date();

  constructor(
    readonly aggregateId: string,
    readonly rubroAnterior: string,
    readonly rubroNuevo: string,
  ) {}
}
