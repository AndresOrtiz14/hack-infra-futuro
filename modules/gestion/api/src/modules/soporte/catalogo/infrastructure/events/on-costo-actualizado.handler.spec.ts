import { DataSource } from 'typeorm';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { OnCostoActualizadoHandler } from './on-costo-actualizado.handler';

const TENANT = '0b6c1c3e-6666-4000-8000-000000000001';

describe('OnCostoActualizadoHandler: el historial de costos', () => {
  let bus: { subscribe: jest.Mock<void, [string, (e: unknown) => Promise<void>]> };
  let insert: jest.Mock;

  const cambio = (extra: Record<string, unknown>) => {
    const [, manejar] = bus.subscribe.mock.calls.find(([nombre]) => nombre === 'producto.costo-actualizado')!;
    return TenantContext.run(TENANT, () =>
      manejar({
        eventName: 'producto.costo-actualizado',
        aggregateId: 'harina',
        occurredOn: new Date(),
        costoAnterior: { pesos: 600 },
        costoNuevo: { pesos: 800 },
        ...extra,
      }),
    );
  };

  beforeEach(() => {
    bus = { subscribe: jest.fn<void, [string, (e: unknown) => Promise<void>]>() };
    insert = jest.fn().mockResolvedValue(undefined);
    new OnCostoActualizadoHandler(
      bus as unknown as DomainEventBus,
      { manager: { insert } } as unknown as DataSource,
    ).onModuleInit();
  });

  it('anota el cambio a mano', async () => {
    await cambio({ origen: 'manual' });
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it('el aviso de la compra no se anota otra vez: la compra ya escribió su renglón con su marca', async () => {
    await cambio({ origen: 'compra', historialEscrito: true });
    expect(insert).not.toHaveBeenCalled();
  });
});
