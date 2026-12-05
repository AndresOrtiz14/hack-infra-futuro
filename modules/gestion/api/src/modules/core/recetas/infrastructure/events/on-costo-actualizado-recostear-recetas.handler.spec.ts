import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { RecostearRecetasQueUsanUseCase } from '../../application/recostear-recetas-que-usan.use-case';
import { OnCostoActualizadoRecostearRecetasHandler } from './on-costo-actualizado-recostear-recetas.handler';

describe('OnCostoActualizadoRecostearRecetasHandler', () => {
  let bus: { subscribe: jest.Mock<void, [string, (e: unknown) => Promise<void>]> };
  let execute: jest.Mock;

  const cambiarCosto = (origen: string) => {
    const [, manejar] = bus.subscribe.mock.calls.find(([nombre]) => nombre === 'producto.costo-actualizado')!;
    return manejar({ eventName: 'producto.costo-actualizado', aggregateId: 'harina', occurredOn: new Date(), origen });
  };

  beforeEach(() => {
    bus = { subscribe: jest.fn<void, [string, (e: unknown) => Promise<void>]>() };
    execute = jest.fn().mockResolvedValue([]);
    new OnCostoActualizadoRecostearRecetasHandler(
      bus as unknown as DomainEventBus,
      { execute } as unknown as RecostearRecetasQueUsanUseCase,
    ).onModuleInit();
  });

  it('la compra que movió el costo del insumo recostea las recetas que lo usan', async () => {
    await cambiarCosto('compra');
    expect(execute).toHaveBeenCalledWith('harina');
  });

  it('el costo que escribió la propia receta no se vuelve a mirar: ya bajó por las sub recetas', async () => {
    await cambiarCosto('receta');
    expect(execute).not.toHaveBeenCalled();
  });
});
