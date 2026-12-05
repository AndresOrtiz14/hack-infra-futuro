import { EntityManager } from 'typeorm';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { encolarEnOutbox } from './outbox.store';
import { OutboxEventOrmEntity } from './outbox-event.orm-entity';

const PERSONA = '11111111-1111-1111-1111-111111111111';

/** Un manager que solo guarda lo que le pasan, para mirar las filas. */
function managerQueAnota(): { manager: EntityManager; filas: OutboxEventOrmEntity[] } {
  const filas: OutboxEventOrmEntity[] = [];
  const manager = {
    save: jest.fn((_entidad: unknown, nuevas: OutboxEventOrmEntity[]) => {
      filas.push(...nuevas);
      return Promise.resolve(nuevas);
    }),
  } as unknown as EntityManager;
  return { manager, filas };
}

const evento = { eventName: 'comprobante.anulado', aggregateId: 'venta-1', occurredOn: new Date(), folio: 3 };

describe('encolarEnOutbox', () => {
  it('deja en el payload quién lo hizo, para que la bitácora lo sepa cuando el evento llega por el buzón', async () => {
    const { manager, filas } = managerQueAnota();
    await UsuarioContext.run(PERSONA, () => encolarEnOutbox(manager, 'tenant-1', 'venta-1', [evento]));
    expect(filas[0].payload).toEqual(expect.objectContaining({ eventName: 'comprobante.anulado', folio: 3, actorId: PERSONA }));
  });

  it('sin persona (un cron, el alta de un negocio) el payload queda igual que siempre', async () => {
    const { manager, filas } = managerQueAnota();
    await UsuarioContext.run(null, () => encolarEnOutbox(manager, 'tenant-1', 'venta-1', [evento]));
    expect(filas[0].payload).not.toHaveProperty('actorId');
    expect(filas[0].payload).toBe(evento);
  });
});
