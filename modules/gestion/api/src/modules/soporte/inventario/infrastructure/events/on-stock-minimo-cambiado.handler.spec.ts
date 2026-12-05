import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { StockProducto } from '../../domain/entities/stock-producto.entity';
import { ActualizarStockMinimoUseCase } from '../../application/actualizar-stock-minimo.use-case';
import { LocalesPort } from '../../application/ports/locales.port';
import { InMemoryStockRepository } from '../persistence/in-memory/in-memory-stock.repository';
import { OnStockMinimoCambiadoHandler } from './on-stock-minimo-cambiado.handler';

const ARROZ = 'arroz-1';
const PLATO = 'plato-1';

class UnLocal extends LocalesPort {
  listarAbiertos(): Promise<string[]> {
    return Promise.resolve(['local-1']);
  }
}

describe('OnStockMinimoCambiadoHandler · el mínimo del producto llega a Stock', () => {
  let bus: DomainEventBus;
  let stocks: InMemoryStockRepository;

  const cambiar = (productoId: string, stockMinimo: number) =>
    bus.publishStrict({
      eventName: 'producto.stock-minimo-cambio',
      aggregateId: productoId,
      occurredOn: new Date(),
      stockMinimo,
    } as never);

  beforeEach(async () => {
    bus = new DomainEventBus();
    stocks = new InMemoryStockRepository();
    await stocks.guardar(
      StockProducto.crear({ productoId: UniqueEntityId.desde(ARROZ), cantidadInicial: 5 }),
    );
    const locales = new UnLocal();
    jest
      .spyOn(SucursalContext, 'runEn')
      .mockImplementation(<T>(_local: string, fn: () => T): T => fn());
    new OnStockMinimoCambiadoHandler(
      bus,
      new ActualizarStockMinimoUseCase(stocks, new InMemoryEventPublisher()),
      locales,
    ).onModuleInit();
  });

  afterEach(() => jest.restoreAllMocks());

  it('"avisar cuando queden 12" en la ficha del producto deja la ficha de stock bajo mínimo', async () => {
    await cambiar(ARROZ, 12);

    const ficha = await stocks.buscarPorProducto(UniqueEntityId.desde(ARROZ));
    expect(ficha!.stockMinimo).toBe(12);
    expect(ficha!.estaBajoMinimo()).toBe(true);
  });

  it('el producto sin ficha (lo arma la cocina) no traba el aviso', async () => {
    await expect(cambiar(PLATO, 3)).resolves.toBeUndefined();
  });
});
