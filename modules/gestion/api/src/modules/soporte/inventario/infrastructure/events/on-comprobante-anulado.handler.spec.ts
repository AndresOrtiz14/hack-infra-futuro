import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { StockProducto } from '../../domain/entities/stock-producto.entity';
import { RegistrarEntradaStockUseCase } from '../../application/registrar-entrada-stock.use-case';
import { RegistrarSalidaStockUseCase } from '../../application/registrar-salida-stock.use-case';
import { InMemoryStockRepository } from '../persistence/in-memory/in-memory-stock.repository';
import { InMemoryMovimientoStockRepository } from '../persistence/in-memory/in-memory-movimiento-stock.repository';
import { OnComprobanteEmitidoHandler } from './on-comprobante-emitido.handler';
import { OnComprobanteAnuladoHandler } from './on-comprobante-anulado.handler';

const PAN = 'pan-1';
const LECHE = 'leche-1';

/** La boleta que el SII rechazó y se anula: lo que salió con ella vuelve al estante. */
describe('OnComprobanteAnuladoHandler · anular una venta repone su stock', () => {
  let bus: DomainEventBus;
  let stocks: InMemoryStockRepository;
  let movimientos: InMemoryMovimientoStockRepository;

  const cantidadDe = async (productoId: string) =>
    (await stocks.buscarPorProducto(UniqueEntityId.desde(productoId)))!.cantidad;

  const anular = (aggregateId = 'venta-1', folio = 7) =>
    bus.publishStrict({ eventName: 'comprobante.anulado', aggregateId, occurredOn: new Date(), clienteId: 'c', folio } as never);

  beforeEach(async () => {
    bus = new DomainEventBus();
    movimientos = new InMemoryMovimientoStockRepository();
    stocks = new InMemoryStockRepository(movimientos);
    for (const id of [PAN, LECHE]) {
      await stocks.guardar(StockProducto.crear({ productoId: UniqueEntityId.desde(id), cantidadInicial: 10 }));
    }
    const publisher = new InMemoryEventPublisher();
    new OnComprobanteEmitidoHandler(bus, new RegistrarSalidaStockUseCase(stocks, movimientos, publisher)).onModuleInit();
    new OnComprobanteAnuladoHandler(bus, movimientos, new RegistrarEntradaStockUseCase(stocks, movimientos, publisher)).onModuleInit();

    await bus.publishStrict({
      eventName: 'comprobante.emitido',
      aggregateId: 'venta-1',
      occurredOn: new Date(),
      snapshot: {
        lineas: [
          { numeroLinea: 1, cantidad: 3, productoId: PAN },
          { numeroLinea: 2, cantidad: 2, productoId: LECHE },
          { numeroLinea: 3, cantidad: 1, productoId: null },
        ],
      },
    } as never);
  });

  it('lo que salió con la venta vuelve, línea por línea', async () => {
    expect(await cantidadDe(PAN)).toBe(7);

    await anular();

    expect(await cantidadDe(PAN)).toBe(10);
    expect(await cantidadDe(LECHE)).toBe(10);
  });

  it('el camino rápido y el buzón no reponen dos veces', async () => {
    await anular();
    await anular();
    expect(await cantidadDe(PAN)).toBe(10);
  });

  it('el borrador descartado no tiene nada que reponer', async () => {
    await anular('borrador-1', 0);
    expect(await cantidadDe(PAN)).toBe(7);
  });

  it('repone en el local donde salió la mercadería, no en el de quien anula', async () => {
    jest.spyOn(movimientos, 'conLocalPorPrefijo').mockImplementation(async (prefijo) =>
      (await InMemoryMovimientoStockRepository.prototype.conLocalPorPrefijo.call(movimientos, prefijo)).map((m) => ({
        ...m,
        local: 'local-centro',
      })),
    );
    const locales: string[] = [];
    jest.spyOn(SucursalContext, 'runEn').mockImplementation(<T>(local: string, fn: () => T): T => {
      locales.push(local);
      return fn();
    });

    await anular();

    expect(locales).toEqual(['local-centro', 'local-centro']);
    expect(await cantidadDe(PAN)).toBe(10);
  });

  afterEach(() => jest.restoreAllMocks());
});
