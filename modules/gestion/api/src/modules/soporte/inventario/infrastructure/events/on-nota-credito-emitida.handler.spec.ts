import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { RegistrarEntradaStockUseCase } from '../../application/registrar-entrada-stock.use-case';
import { RegistrarSalidaStockUseCase } from '../../application/registrar-salida-stock.use-case';
import { StockNoEncontradoException } from '../../inventario.exceptions';
import { OnNotaCreditoEmitidaHandler } from './on-nota-credito-emitida.handler';

describe('OnNotaCreditoEmitidaHandler (la devolución repone el stock)', () => {
  let handler: OnNotaCreditoEmitidaHandler;
  let bus: jest.Mocked<DomainEventBus>;
  let registrarEntrada: jest.Mocked<RegistrarEntradaStockUseCase>;

  beforeEach(() => {
    bus = { subscribe: jest.fn(), publish: jest.fn(), publishStrict: jest.fn() } as any;
    registrarEntrada = { execute: jest.fn() } as any;
    handler = new OnNotaCreditoEmitidaHandler(bus, registrarEntrada);
  });

  const dispatch = (lineas: unknown[], aggregateId = 'nc-1') => {
    handler.onModuleInit();
    const callback = bus.subscribe.mock.calls.find((c) => c[0] === 'nota-credito.emitida')![1];
    return callback({
      eventName: 'nota-credito.emitida',
      aggregateId,
      comprobanteId: 'comp-1',
      occurredOn: new Date(),
      snapshot: { lineas },
    } as any);
  };

  it('se suscribe a nota-credito.emitida en onModuleInit', () => {
    handler.onModuleInit();
    expect(bus.subscribe).toHaveBeenCalledWith('nota-credito.emitida', expect.any(Function));
  });

  it('repone el stock de cada línea acreditada', async () => {
    await dispatch([
      { numeroLinea: 1, cantidad: 6, productoId: 'prod-a' },
      { numeroLinea: 2, cantidad: 2, productoId: 'prod-b' },
    ]);

    expect(registrarEntrada.execute).toHaveBeenCalledTimes(2);
    expect(registrarEntrada.execute).toHaveBeenCalledWith({
      productoId: 'prod-a',
      cantidad: 6,
      motivo: 'anulacion_venta',
      referenciaId: 'nota-credito:nc-1:1',
    });
  });

  it('en una devolución PARCIAL repone solo lo devuelto, no lo vendido', async () => {
    // El snapshot de la NC lleva únicamente las líneas y cantidades acreditadas:
    // de 6 cervezas vendidas se devolvieron 2.
    await dispatch([{ numeroLinea: 1, cantidad: 2, productoId: 'prod-a' }]);

    expect(registrarEntrada.execute).toHaveBeenCalledTimes(1);
    expect(registrarEntrada.execute).toHaveBeenCalledWith(
      expect.objectContaining({ productoId: 'prod-a', cantidad: 2 }),
    );
  });

  it('ignora los renglones libres (sin productoId no hay ficha que reponer)', async () => {
    await dispatch([
      { numeroLinea: 1, cantidad: 1, productoId: null },
      { numeroLinea: 2, cantidad: 3, productoId: 'prod-a' },
    ]);

    expect(registrarEntrada.execute).toHaveBeenCalledTimes(1);
    expect(registrarEntrada.execute).toHaveBeenCalledWith(
      expect.objectContaining({ productoId: 'prod-a' }),
    );
  });

  it('la referencia incluye NC y número de línea: reentregar el evento no duplica stock', async () => {
    await dispatch([{ numeroLinea: 3, cantidad: 1, productoId: 'prod-a' }], 'nc-99');

    expect(registrarEntrada.execute).toHaveBeenCalledWith(
      expect.objectContaining({ referenciaId: 'nota-credito:nc-99:3' }),
    );
  });

  it('un producto sin ficha de stock no rompe la devolución: sigue con las demás líneas', async () => {
    registrarEntrada.execute
      .mockRejectedValueOnce(new StockNoEncontradoException('prod-a'))
      .mockResolvedValueOnce(undefined as never);

    await expect(
      dispatch([
        { numeroLinea: 1, cantidad: 1, productoId: 'prod-a' },
        { numeroLinea: 2, cantidad: 1, productoId: 'prod-b' },
      ]),
    ).resolves.not.toThrow();

    expect(registrarEntrada.execute).toHaveBeenCalledTimes(2);
  });

  it('un error inesperado sí propaga, para que el outbox reintente', async () => {
    registrarEntrada.execute.mockRejectedValueOnce(new Error('se cayó la base'));

    await expect(dispatch([{ numeroLinea: 1, cantidad: 1, productoId: 'prod-a' }])).rejects.toThrow(
      'se cayó la base',
    );
  });

  it('un evento sin líneas no hace nada', async () => {
    await dispatch([]);
    expect(registrarEntrada.execute).not.toHaveBeenCalled();
  });

  /**
   * CON TOPE POR RENGLÓN Y "VUELVE AL ESTANTE" (29-11-2026): ventas manda cuánto
   * de cada renglón puede volver, y si vuelve al estante o va a merma.
   */
  describe('con lo que dice ventas que vuelve al stock', () => {
    const entrada = jest.fn();
    const salida = jest.fn();

    const dispatchConStock = (
      lineas: Array<{ numeroLinea: number; cantidad: number; productoId: string }>,
      alStock: { vuelveAlEstante: boolean; lineas: Array<{ numeroLinea: number; cantidad: number }> },
    ) => {
      const suscripciones: Array<[string, (e: unknown) => Promise<void>]> = [];
      const conStock = new OnNotaCreditoEmitidaHandler(
        { subscribe: (nombre: string, fn: (e: unknown) => Promise<void>) => suscripciones.push([nombre, fn]) } as unknown as DomainEventBus,
        { execute: entrada } as unknown as RegistrarEntradaStockUseCase,
        { execute: salida } as unknown as RegistrarSalidaStockUseCase,
      );
      conStock.onModuleInit();
      return suscripciones[0][1]({
        eventName: 'nota-credito.emitida',
        aggregateId: 'nc-1',
        comprobanteId: 'comp-1',
        occurredOn: new Date(),
        snapshot: { lineas },
        alStock,
      });
    };

    beforeEach(() => {
      entrada.mockReset().mockResolvedValue('registrado');
      salida.mockReset().mockResolvedValue(undefined);
    });

    it('no repone más de lo vendido: 100 latas en la nota, 6 en la venta, vuelven 6', async () => {
      await dispatchConStock([{ numeroLinea: 1, cantidad: 100, productoId: 'lata' }], {
        vuelveAlEstante: true,
        lineas: [{ numeroLinea: 1, cantidad: 6 }],
      });

      expect(entrada).toHaveBeenCalledWith(expect.objectContaining({ productoId: 'lata', cantidad: 6 }));
      expect(salida).not.toHaveBeenCalled();
    });

    it('lo que ya no queda por devolver no entra', async () => {
      await dispatchConStock([{ numeroLinea: 1, cantidad: 2, productoId: 'lata' }], {
        vuelveAlEstante: true,
        lineas: [{ numeroLinea: 1, cantidad: 0 }],
      });

      expect(entrada).not.toHaveBeenCalled();
    });

    it('si no vuelve al estante, entra y sale como merma: el stock no sube y la pérdida queda anotada', async () => {
      await dispatchConStock([{ numeroLinea: 1, cantidad: 2, productoId: 'lata' }], {
        vuelveAlEstante: false,
        lineas: [{ numeroLinea: 1, cantidad: 2 }],
      });

      expect(entrada).toHaveBeenCalledWith(
        expect.objectContaining({ productoId: 'lata', cantidad: 2, referenciaId: 'nota-credito:nc-1:1' }),
      );
      expect(salida).toHaveBeenCalledWith({
        productoId: 'lata',
        cantidad: 2,
        motivo: 'merma',
        referenciaId: 'nota-credito:nc-1:1:merma',
        permitirNegativo: true,
      });
    });
  });
});
