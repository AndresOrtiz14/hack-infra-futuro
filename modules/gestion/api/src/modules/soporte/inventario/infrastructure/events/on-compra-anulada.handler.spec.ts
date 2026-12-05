import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { StockProducto } from '../../domain/entities/stock-producto.entity';
import { RegistrarEntradaStockUseCase } from '../../application/registrar-entrada-stock.use-case';
import { RegistrarSalidaStockUseCase } from '../../application/registrar-salida-stock.use-case';
import { InMemoryStockRepository } from '../persistence/in-memory/in-memory-stock.repository';
import { InMemoryMovimientoStockRepository } from '../persistence/in-memory/in-memory-movimiento-stock.repository';
import { OnCompraIngresadaHandler } from './on-compra-ingresada.handler';
import { OnCompraAnuladaHandler } from './on-compra-anulada.handler';

const ARROZ = 'arroz-1';
const TOMATE = 'tomate-1';
const SIN_FICHA = 'salsa-1';

/**
 * La escena de la revisión del 15-09: una factura cargada con 120 en vez de 20
 * se anula, y las unidades se quedaban en el stock.
 */
describe('OnCompraAnuladaHandler · anular una compra saca del stock lo que metió', () => {
  let bus: DomainEventBus;
  let stocks: InMemoryStockRepository;
  let movimientos: InMemoryMovimientoStockRepository;

  const cantidadDe = async (productoId: string) =>
    (await stocks.buscarPorProducto(UniqueEntityId.desde(productoId)))!.cantidad;

  const anular = (lineas: Array<{ productoId: string; cantidad: number }>) =>
    bus.publishStrict({
      eventName: 'compra.anulada',
      aggregateId: 'compra-1',
      occurredOn: new Date(),
      lineas,
    } as never);

  beforeEach(async () => {
    bus = new DomainEventBus();
    movimientos = new InMemoryMovimientoStockRepository();
    stocks = new InMemoryStockRepository(movimientos);
    for (const [id, inicial] of [
      [ARROZ, 5],
      [TOMATE, 0],
    ] as const) {
      await stocks.guardar(
        StockProducto.crear({ productoId: UniqueEntityId.desde(id), cantidadInicial: inicial }),
      );
    }
    const publisher = new InMemoryEventPublisher();
    const entrada = new RegistrarEntradaStockUseCase(stocks, movimientos, publisher);
    const salida = new RegistrarSalidaStockUseCase(stocks, movimientos, publisher);
    new OnCompraIngresadaHandler(bus, entrada, salida).onModuleInit();
    new OnCompraAnuladaHandler(bus, movimientos, salida).onModuleInit();

    const lineas = [
      { productoId: ARROZ, cantidad: 120 },
      { productoId: TOMATE, cantidad: 30, descartado: 4 },
      { productoId: SIN_FICHA, cantidad: 7 },
    ];
    await bus.publishStrict({
      eventName: 'compra.ingresada',
      aggregateId: 'compra-1',
      occurredOn: new Date(),
      lineas,
    } as never);
  });

  it('las unidades vuelven a lo que había antes de la compra', async () => {
    expect(await cantidadDe(ARROZ)).toBe(125);
    expect(await cantidadDe(TOMATE)).toBe(26);

    await anular([
      { productoId: ARROZ, cantidad: 120 },
      { productoId: TOMATE, cantidad: 30 },
      { productoId: SIN_FICHA, cantidad: 7 },
    ]);

    expect(await cantidadDe(ARROZ)).toBe(5);
    // Lo que se tiró al abrir el cajón ya había salido como merma: se saca el resto.
    expect(await cantidadDe(TOMATE)).toBe(0);
  });

  it('no borra la entrada: agrega una salida con motivo anulacion_compra', async () => {
    await anular([{ productoId: ARROZ, cantidad: 120 }]);

    const historial = await movimientos.listarPorProducto(UniqueEntityId.desde(ARROZ));
    const motivos = historial.map((m) => `${m.tipo.codigo}:${m.motivo.codigo}:${m.cantidad}`);
    expect(motivos).toEqual(expect.arrayContaining(['entrada:compra:120', 'salida:anulacion_compra:120']));
  });

  it('si llega dos veces, saca una sola', async () => {
    const lineas = [{ productoId: ARROZ, cantidad: 120 }];
    await anular(lineas);
    await anular(lineas);

    expect(await cantidadDe(ARROZ)).toBe(5);
  });

  // Dos locales: la compra se cargó en Centro y el dueño la anula parado en
  // Norte. La mercadería tiene que salir de Centro, que es donde entró.
  it('saca del local donde entró, no del local de quien anula', async () => {
    jest.spyOn(movimientos, 'localDeLaReferencia').mockResolvedValue('local-centro');
    const locales: string[] = [];
    jest.spyOn(SucursalContext, 'runEn').mockImplementation(<T>(local: string, fn: () => T): T => {
      locales.push(local);
      return fn();
    });

    await anular([{ productoId: ARROZ, cantidad: 120 }]);

    expect(locales).toEqual(['local-centro']);
    expect(await cantidadDe(ARROZ)).toBe(5);
    jest.restoreAllMocks();
  });

  it('si parte ya se vendió, deja el negativo en vez de trabar el buzón', async () => {
    const salida = new RegistrarSalidaStockUseCase(stocks, movimientos, new InMemoryEventPublisher());
    await salida.execute({ productoId: ARROZ, cantidad: 110, motivo: 'venta', permitirNegativo: true });

    await anular([{ productoId: ARROZ, cantidad: 120 }]);

    expect(await cantidadDe(ARROZ)).toBe(-105);
  });
});
