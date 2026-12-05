import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { AbrirStockProductoUseCase } from '../../application/abrir-stock-producto.use-case';
import { StockYaAbiertoException } from '../../inventario.exceptions';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { LocalesPort } from '../../application/ports/locales.port';
import { OnProductoCreadoHandler } from './on-producto-creado.handler';

const CASA_MATRIZ = '11111111-1111-4111-8111-111111111111';
const NORTE = '22222222-2222-4222-8222-222222222222';

describe('OnProductoCreadoHandler', () => {
  let handler: OnProductoCreadoHandler;
  let bus: jest.Mocked<DomainEventBus>;
  let abrirStock: jest.Mocked<AbrirStockProductoUseCase>;
  let locales: jest.Mocked<LocalesPort>;

  beforeEach(() => {
    bus = { subscribe: jest.fn(), publish: jest.fn(), publishStrict: jest.fn() } as any;
    abrirStock = { execute: jest.fn() } as any;
    // Un solo local: el handler abre una ficha por local, y con uno solo se
    // comporta igual que antes de las sucursales.
    locales = { listarAbiertos: jest.fn().mockResolvedValue([CASA_MATRIZ]) } as any;
    handler = new OnProductoCreadoHandler(bus, abrirStock, locales);
  });

  it('se suscribe a producto.creado en onModuleInit', () => {
    handler.onModuleInit();
    expect(bus.subscribe).toHaveBeenCalledWith('producto.creado', expect.any(Function));
  });

  it('abre el stock del producto en 0 al recibir producto.creado', async () => {
    handler.onModuleInit();
    const callback = bus.subscribe.mock.calls.find((c) => c[0] === 'producto.creado')![1];

    await callback({
      eventName: 'producto.creado',
      aggregateId: 'prod-1',
      occurredOn: new Date(),
      nombre: 'Coca-Cola 1.5L',
      codigo: 'COCA-15',
      precio: { pesos: 1500 },
    } as any);

    expect(abrirStock.execute).toHaveBeenCalledWith({ productoId: 'prod-1' });
  });

  it('ignora StockYaAbiertoException (reentrega idempotente del evento)', async () => {
    handler.onModuleInit();
    const callback = bus.subscribe.mock.calls.find((c) => c[0] === 'producto.creado')![1];
    abrirStock.execute.mockRejectedValueOnce(new StockYaAbiertoException('prod-1'));

    await expect(
      callback({
        eventName: 'producto.creado',
        aggregateId: 'prod-1',
        occurredOn: new Date(),
        nombre: 'Coca-Cola 1.5L',
        codigo: 'COCA-15',
        precio: { pesos: 1500 },
      } as any),
    ).resolves.toBeUndefined();
  });

  describe('con más de un local', () => {
    const producto = {
      eventName: 'producto.creado',
      aggregateId: 'prod-1',
      occurredOn: new Date(),
      nombre: 'Coca-Cola 1.5L',
      codigo: 'COCA-15',
      precio: { pesos: 1500 },
    } as any;

    it('abre la ficha en TODOS los locales abiertos', async () => {
      // Si abriera solo en uno, el producto quedaría invendible en el otro:
      // el primer movimiento fallaría con "no existe stock".
      locales.listarAbiertos.mockResolvedValue([CASA_MATRIZ, NORTE]);
      handler.onModuleInit();
      const callback = bus.subscribe.mock.calls.find((c) => c[0] === 'producto.creado')![1];

      await callback(producto);

      expect(abrirStock.execute).toHaveBeenCalledTimes(2);
    });

    it('cada ficha se abre en el scope de SU local', async () => {
      locales.listarAbiertos.mockResolvedValue([CASA_MATRIZ, NORTE]);
      const localesVistos: (string | null)[] = [];
      abrirStock.execute.mockImplementation(async () => {
        localesVistos.push(SucursalContext.filtro());
        return { id: 'stock-1', cantidad: 0 };
      });
      handler.onModuleInit();
      const callback = bus.subscribe.mock.calls.find((c) => c[0] === 'producto.creado')![1];

      await callback(producto);

      // El scope importa porque este manejador también corre desde el poller
      // del outbox, que no tiene local: sin `runEn` cada ficha se escribiría
      // sin sucursal y la escritura fallaría.
      expect(localesVistos).toEqual([CASA_MATRIZ, NORTE]);
    });

    it('EL STOCK INICIAL VA SOLO AL LOCAL DONDE SE CARGÓ EL ARCHIVO; los otros nacen en 0 (O7-RF4)', async () => {
      locales.listarAbiertos.mockResolvedValue([CASA_MATRIZ, NORTE]);
      handler.onModuleInit();
      const callback = bus.subscribe.mock.calls.find((c) => c[0] === 'producto.creado')![1];

      // La importación corre parada en el local Norte (el camino rápido lo ve
      // en la request, y el buzón lo restaura de la fila del evento).
      await SucursalContext.runEn(NORTE, () => callback(Object.assign({}, producto as DomainEvent, { stockInicial: 24 })));

      expect(abrirStock.execute.mock.calls.map((c) => c[0])).toEqual([
        { productoId: 'prod-1' },
        { productoId: 'prod-1', cantidadInicial: 24 },
      ]);
    });

    it('sin un local de origen, el stock inicial no se le inventa a ninguno', async () => {
      locales.listarAbiertos.mockResolvedValue([CASA_MATRIZ, NORTE]);
      handler.onModuleInit();
      const callback = bus.subscribe.mock.calls.find((c) => c[0] === 'producto.creado')![1];

      await callback(Object.assign({}, producto as DomainEvent, { stockInicial: 24 }));

      expect(abrirStock.execute.mock.calls.map((c) => c[0])).toEqual([{ productoId: 'prod-1' }, { productoId: 'prod-1' }]);
    });

    it('que un local ya la tenga no frena a los demás', async () => {
      locales.listarAbiertos.mockResolvedValue([CASA_MATRIZ, NORTE]);
      abrirStock.execute.mockRejectedValueOnce(new StockYaAbiertoException('prod-1'));
      handler.onModuleInit();
      const callback = bus.subscribe.mock.calls.find((c) => c[0] === 'producto.creado')![1];

      await callback(producto);

      expect(abrirStock.execute).toHaveBeenCalledTimes(2);
    });
  });

  it('propaga cualquier otro error', async () => {
    handler.onModuleInit();
    const callback = bus.subscribe.mock.calls.find((c) => c[0] === 'producto.creado')![1];
    abrirStock.execute.mockRejectedValueOnce(new Error('boom'));

    await expect(
      callback({
        eventName: 'producto.creado',
        aggregateId: 'prod-1',
        occurredOn: new Date(),
        nombre: 'Coca-Cola 1.5L',
        codigo: 'COCA-15',
        precio: { pesos: 1500 },
      } as any),
    ).rejects.toThrow('boom');
  });
});
