import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { DomainEvent } from '@shared/domain/domain-event';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryStockRepository } from '../persistence/in-memory/in-memory-stock.repository';
import { InMemoryMovimientoStockRepository } from '../persistence/in-memory/in-memory-movimiento-stock.repository';
import { AbrirStockProductoUseCase } from '../../application/abrir-stock-producto.use-case';
import { RegistrarEntradaStockUseCase } from '../../application/registrar-entrada-stock.use-case';
import { RegistrarSalidaStockUseCase } from '../../application/registrar-salida-stock.use-case';
import { StockNoEncontradoException } from '../../inventario.exceptions';
import { OnCompraIngresadaHandler } from './on-compra-ingresada.handler';

describe('OnCompraIngresadaHandler', () => {
  let handler: OnCompraIngresadaHandler;
  let bus: jest.Mocked<DomainEventBus>;
  let registrarEntrada: jest.Mocked<RegistrarEntradaStockUseCase>;
  let registrarSalida: jest.Mocked<RegistrarSalidaStockUseCase>;

  beforeEach(() => {
    bus = { subscribe: jest.fn(), publish: jest.fn(), publishStrict: jest.fn() } as any;
    registrarEntrada = { execute: jest.fn() } as any;
    registrarSalida = { execute: jest.fn() } as any;
    handler = new OnCompraIngresadaHandler(bus, registrarEntrada, registrarSalida);
  });

  const dispatch = (lineas: unknown[]) => {
    handler.onModuleInit();
    const callback = bus.subscribe.mock.calls.find((c) => c[0] === 'compra.ingresada')![1];
    return callback({
      eventName: 'compra.ingresada',
      aggregateId: 'compra-1',
      occurredOn: new Date(),
      lineas,
    } as any);
  };

  it('se suscribe a compra.ingresada en onModuleInit', () => {
    handler.onModuleInit();
    expect(bus.subscribe).toHaveBeenCalledWith('compra.ingresada', expect.any(Function));
  });

  it('registra una entrada de stock por cada línea con productoId, con referenciaId por índice', async () => {
    await dispatch([
      { productoId: 'prod-1', cantidad: 10 },
      { cantidad: 5 }, // sin productoId: se ignora
    ]);

    expect(registrarEntrada.execute).toHaveBeenCalledTimes(1);
    expect(registrarEntrada.execute).toHaveBeenCalledWith({
      productoId: 'prod-1',
      cantidad: 10,
      motivo: 'compra',
      referenciaId: 'compra:compra-1:0',
      enBultos: false,
    });
  });

  it('usa el índice de línea en la referenciaId para no colisionar entre líneas del mismo producto', async () => {
    await dispatch([
      { productoId: 'prod-1', cantidad: 10 },
      { productoId: 'prod-1', cantidad: 3 },
    ]);

    expect(registrarEntrada.execute).toHaveBeenNthCalledWith(1, {
      productoId: 'prod-1',
      cantidad: 10,
      motivo: 'compra',
      referenciaId: 'compra:compra-1:0',
      enBultos: false,
    });
    expect(registrarEntrada.execute).toHaveBeenNthCalledWith(2, {
      productoId: 'prod-1',
      cantidad: 3,
      motivo: 'compra',
      referenciaId: 'compra:compra-1:1',
      enBultos: false,
    });
  });

  it('ignora StockNoEncontradoException y sigue con las demás líneas', async () => {
    registrarEntrada.execute
      .mockRejectedValueOnce(new StockNoEncontradoException('prod-1'))
      .mockResolvedValueOnce('registrado');

    await dispatch([
      { productoId: 'prod-1', cantidad: 1 },
      { productoId: 'prod-2', cantidad: 1 },
    ]);

    expect(registrarEntrada.execute).toHaveBeenCalledTimes(2);
  });

  it('propaga cualquier otro error', async () => {
    registrarEntrada.execute.mockRejectedValueOnce(new Error('boom'));
    await expect(dispatch([{ productoId: 'prod-1', cantidad: 1 }])).rejects.toThrow('boom');
  });
  /**
   * LO QUE SE TIRA AL ABRIR EL CAJÓN.
   *
   * Entra TODO lo que se compró, porque esa plata salió, y sale como merma lo
   * que se descartó: el stock queda en lo vendible y la pérdida se ve con su
   * plata a fin de mes.
   */
  describe('descarte al recibir', () => {
    it('entra todo lo comprado y sale como merma lo descartado', async () => {
      await dispatch([{ productoId: 'prod-1', cantidad: 20, descartado: 3 }]);

      expect(registrarEntrada.execute).toHaveBeenCalledWith(
        expect.objectContaining({ cantidad: 20, motivo: 'compra' }),
      );
      expect(registrarSalida.execute).toHaveBeenCalledWith({
        productoId: 'prod-1',
        cantidad: 3,
        motivo: 'merma',
        referenciaId: 'compra:compra-1:0:merma',
        permitirNegativo: true,
      });
    });

    it('sin descarte no se anota ninguna merma', async () => {
      await dispatch([{ productoId: 'prod-1', cantidad: 20 }]);

      expect(registrarSalida.execute).not.toHaveBeenCalled();
    });

    it('descartar cero tampoco anota merma', async () => {
      await dispatch([{ productoId: 'prod-1', cantidad: 20, descartado: 0 }]);

      expect(registrarSalida.execute).not.toHaveBeenCalled();
    });

    it('la referencia de la merma es propia: reintentar no la descuenta dos veces', async () => {
      await dispatch([
        { productoId: 'prod-1', cantidad: 20, descartado: 3 },
        { productoId: 'prod-1', cantidad: 10, descartado: 1 },
      ]);

      expect(registrarSalida.execute).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ referenciaId: 'compra:compra-1:1:merma' }),
      );
    });
  });

  /**
   * EL DESCARTE SOBRE UN PRODUCTO EN NEGATIVO (revisión del 28-11-2026, #110).
   *
   * Con los casos de uso de verdad: el minimarket tiene cientos de productos en
   * negativo, y el descarte que lo dejaba más abajo se rechazaba y trababa la
   * factura entera.
   */
  describe('descarte sobre un producto que ya está en negativo', () => {
    it('la compra entra y el descarte se anota aunque el stock siga negativo', async () => {
      const movimientos = new InMemoryMovimientoStockRepository();
      const stocks = new InMemoryStockRepository(movimientos);
      const publisher = new InMemoryEventPublisher();
      const deVerdad = new OnCompraIngresadaHandler(
        bus,
        new RegistrarEntradaStockUseCase(stocks, movimientos, publisher),
        new RegistrarSalidaStockUseCase(stocks, movimientos, publisher),
      );
      await new AbrirStockProductoUseCase(stocks, movimientos, publisher, {
        loArmaLaCocina: () => Promise.resolve(false),
        minimoParaAvisar: () => Promise.resolve(0),
      }).execute({ productoId: 'prod-1' });
      // Vendido sin stock: queda en -30, como los productos del minimarket.
      await new RegistrarSalidaStockUseCase(stocks, movimientos, publisher).execute({
        productoId: 'prod-1',
        cantidad: 30,
        motivo: 'venta',
        permitirNegativo: true,
      });

      deVerdad.onModuleInit();
      const callback = bus.subscribe.mock.calls.at(-1)![1];
      const compra: DomainEvent & { lineas: unknown[] } = {
        eventName: 'compra.ingresada',
        aggregateId: 'compra-1',
        occurredOn: new Date(),
        lineas: [{ productoId: 'prod-1', cantidad: 20, descartado: 3 }],
      };
      await callback(compra);

      const ficha = await stocks.buscarPorProducto(UniqueEntityId.desde('prod-1'));
      expect(ficha?.cantidad).toBe(-13);
      const kardex = await movimientos.listarPorProducto(UniqueEntityId.desde('prod-1'));
      expect(kardex.map((m) => m.motivo.codigo)).toContain('merma');
    });
  });
});
