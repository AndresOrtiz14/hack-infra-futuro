import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { RegistrarSalidaStockUseCase } from '../../application/registrar-salida-stock.use-case';
import {
  ProductoSinFichaDeStockException,
  StockNoEncontradoException,
  StockYaAbiertoException,
} from '../../inventario.exceptions';
import { OnComprobanteEmitidoHandler } from './on-comprobante-emitido.handler';

describe('OnComprobanteEmitidoHandler', () => {
  let handler: OnComprobanteEmitidoHandler;
  let bus: jest.Mocked<DomainEventBus>;
  let registrarSalida: jest.Mocked<RegistrarSalidaStockUseCase>;

  beforeEach(() => {
    bus = { subscribe: jest.fn(), publish: jest.fn(), publishStrict: jest.fn() } as any;
    registrarSalida = { execute: jest.fn() } as any;
    handler = new OnComprobanteEmitidoHandler(bus, registrarSalida);
  });

  const dispatch = (lineas: unknown[]) => {
    handler.onModuleInit();
    const callback = bus.subscribe.mock.calls.find((c) => c[0] === 'comprobante.emitido')![1];
    return callback({
      eventName: 'comprobante.emitido',
      aggregateId: 'comp-1',
      occurredOn: new Date(),
      tipoDocumento: 'factura',
      numero: 1,
      snapshot: { lineas },
    } as any);
  };

  it('se suscribe a comprobante.emitido en onModuleInit', () => {
    handler.onModuleInit();
    expect(bus.subscribe).toHaveBeenCalledWith('comprobante.emitido', expect.any(Function));
  });

  it('ignora líneas sin productoId (renglón libre, sin vínculo a catálogo)', async () => {
    await dispatch([
      {
        numeroLinea: 1,
        descripcion: 'Servicio sin producto',
        cantidad: 1,
        precioUnitario: { pesos: 1000 },
        montoLinea: { pesos: 1000 },
        exenta: false,
        unidadMedida: 'un',
        productoId: null,
      },
    ]);
    expect(registrarSalida.execute).not.toHaveBeenCalled();
  });

  it('descuenta stock por cada línea que sí referencia un producto, con referenciaId por numeroLinea', async () => {
    await dispatch([
      { numeroLinea: 1, productoId: 'prod-1', cantidad: 2, precioUnitario: { pesos: 1000 }, montoLinea: { pesos: 2000 } },
      { numeroLinea: 2, productoId: null, cantidad: 1, precioUnitario: { pesos: 500 }, montoLinea: { pesos: 500 } },
      { numeroLinea: 3, productoId: 'prod-2', cantidad: 3, precioUnitario: { pesos: 300 }, montoLinea: { pesos: 900 } },
    ]);

    expect(registrarSalida.execute).toHaveBeenCalledTimes(2);
    expect(registrarSalida.execute).toHaveBeenNthCalledWith(1, {
      productoId: 'prod-1',
      cantidad: 2,
      motivo: 'venta',
      referenciaId: 'venta:comp-1:1',
      permitirNegativo: true,
    });
    expect(registrarSalida.execute).toHaveBeenNthCalledWith(2, {
      productoId: 'prod-2',
      cantidad: 3,
      motivo: 'venta',
      referenciaId: 'venta:comp-1:3',
      permitirNegativo: true,
    });
  });

  it('RN-02: pide permitirNegativo para que la venta nunca se salte por falta de stock', async () => {
    await dispatch([
      { numeroLinea: 1, productoId: 'prod-1', cantidad: 5, precioUnitario: { pesos: 100 }, montoLinea: { pesos: 500 } },
    ]);
    expect(registrarSalida.execute).toHaveBeenCalledWith(
      expect.objectContaining({ permitirNegativo: true }),
    );
  });

  it('ignora StockNoEncontradoException y sigue con las demás líneas', async () => {
    registrarSalida.execute
      .mockRejectedValueOnce(new StockNoEncontradoException('prod-1'))
      .mockResolvedValueOnce('registrado');

    await dispatch([
      { numeroLinea: 1, productoId: 'prod-1', cantidad: 1, precioUnitario: { pesos: 100 }, montoLinea: { pesos: 100 } },
      { numeroLinea: 2, productoId: 'prod-2', cantidad: 1, precioUnitario: { pesos: 100 }, montoLinea: { pesos: 100 } },
    ]);

    expect(registrarSalida.execute).toHaveBeenCalledTimes(2);
  });

  it('propaga cualquier otro error', async () => {
    registrarSalida.execute.mockRejectedValueOnce(new Error('boom'));
    await expect(
      dispatch([
        { numeroLinea: 1, productoId: 'prod-1', cantidad: 1, precioUnitario: { pesos: 100 }, montoLinea: { pesos: 100 } },
      ]),
    ).rejects.toThrow('boom');
  });
  describe('el producto sin ficha en el local de la venta (24-10-2026)', () => {
    let abrirStock: { execute: jest.Mock };

    beforeEach(() => {
      abrirStock = { execute: jest.fn().mockResolvedValue({ id: 'ficha', cantidad: 0 }) };
      handler = new OnComprobanteEmitidoHandler(bus, registrarSalida, abrirStock as any);
    });

    it('le abre la ficha y descuenta la venta, en vez de dejarla sin descontar', async () => {
      registrarSalida.execute
        .mockRejectedValueOnce(new StockNoEncontradoException('prod-1'))
        .mockResolvedValueOnce('registrado');

      await dispatch([
        { numeroLinea: 1, productoId: 'prod-1', cantidad: 2, precioUnitario: { pesos: 100 }, montoLinea: { pesos: 200 } },
      ]);

      expect(abrirStock.execute).toHaveBeenCalledWith({ productoId: 'prod-1' });
      expect(registrarSalida.execute).toHaveBeenCalledTimes(2);
      expect(registrarSalida.execute).toHaveBeenLastCalledWith(
        expect.objectContaining({ productoId: 'prod-1', cantidad: 2, referenciaId: 'venta:comp-1:1', permitirNegativo: true }),
      );
    });

    it('si otra entrega ya la abrió, igual descuenta', async () => {
      registrarSalida.execute
        .mockRejectedValueOnce(new StockNoEncontradoException('prod-1'))
        .mockResolvedValueOnce('registrado');
      abrirStock.execute.mockRejectedValueOnce(new StockYaAbiertoException('prod-1'));

      await dispatch([
        { numeroLinea: 1, productoId: 'prod-1', cantidad: 1, precioUnitario: { pesos: 100 }, montoLinea: { pesos: 100 } },
      ]);

      expect(registrarSalida.execute).toHaveBeenCalledTimes(2);
    });

    it('lo que arma la cocina no lleva ficha: no se le abre y la línea se salta', async () => {
      registrarSalida.execute.mockRejectedValueOnce(new StockNoEncontradoException('plato'));
      abrirStock.execute.mockRejectedValueOnce(new ProductoSinFichaDeStockException('plato'));

      await dispatch([
        { numeroLinea: 1, productoId: 'plato', cantidad: 1, precioUnitario: { pesos: 100 }, montoLinea: { pesos: 100 } },
      ]);

      expect(registrarSalida.execute).toHaveBeenCalledTimes(1);
    });
  });
});
