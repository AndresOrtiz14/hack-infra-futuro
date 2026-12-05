import { Injectable } from '@nestjs/common';
import { InjectEntityManager } from '@nestjs/typeorm';
import { EntityManager } from 'typeorm';
import { EventPublisher } from '@shared/application/event-publisher';
import { DomainEvent } from '@shared/domain/domain-event';
import { TenantContext } from '../tenant-context';
import { encolarEnOutbox } from '../outbox/outbox.store';

@Injectable()
export class PostgresEventPublisher implements EventPublisher {
  constructor(
    @InjectEntityManager()
    private readonly entityManager: EntityManager,
  ) {}

  async publish(events: ReadonlyArray<DomainEvent>): Promise<void> {
    if (events.length === 0) {
      return;
    }
    const tenantId = TenantContext.currentTenantId();
    const aggregateId = events[0].aggregateId;
    await encolarEnOutbox(this.entityManager, tenantId, aggregateId, events);
  }
}
