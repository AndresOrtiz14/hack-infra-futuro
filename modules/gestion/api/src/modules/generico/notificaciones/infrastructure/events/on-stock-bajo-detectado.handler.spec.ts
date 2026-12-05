import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { NotificacionRepository } from '../../domain/repositories/notificacion.repository';
import { OnStockBajoDetectadoHandler } from './on-stock-bajo-detectado.handler';
import { SIN_TENANT } from '@shared/infrastructure/tenant-context';

describe('OnStockBajoDetectadoHandler', () => {
  let bus: jest.Mocked<DomainEventBus>;
  let crear: jest.Mocked<CrearNotificacionUseCase>;
  let notificaciones: jest.Mocked<NotificacionRepository>;
  let handler: OnStockBajoDetectadoHandler;

  beforeEach(() => {
    bus = { subscribe: jest.fn(), publish: jest.fn(), publishStrict: jest.fn() } as any;
    crear = { execute: jest.fn() } as any;
    notificaciones = {
      existeReciente: jest.fn().mockResolvedValue(false),
    } as any;
    handler = new OnStockBajoDetectadoHandler(bus, crear, notificaciones);
  });

  it('se suscribe a stock.bajo-detectado en onModuleInit', () => {
    handler.onModuleInit();
    expect(bus.subscribe).toHaveBeenCalledWith('stock.bajo-detectado', expect.any(Function));
  });

  it('dice el nombre del producto, no su código', async () => {
    handler.onModuleInit();
    const callback = bus.subscribe.mock.calls[0][1];
    const occurredOn = new Date('2026-07-10T00:00:00.000Z');

    await callback({
      eventName: 'stock.bajo-detectado',
      aggregateId: 'stock-1',
      occurredOn,
      productoId: 'producto-1',
      cantidad: 3,
      minimo: 6,
      nombreProducto: 'Pisco Capel 35° 1 L',
      sucursalId: 'local-centro',
    } as any);

    // La referencia incluye `occurredOn` (no solo `aggregateId`, que es estable para toda la
    // vida de la ficha de stock): dos cruces DISTINTOS del mismo producto dentro de la ventana de
    // idempotencia no deben confundirse con la reentrega del MISMO evento (ver el doc-comment del
    // handler).
    const referenciaEsperada = `stock-1:${occurredOn.toISOString()}`;
    expect(notificaciones.existeReciente).toHaveBeenCalledWith('stock_bajo', referenciaEsperada, expect.any(Number));
    expect(crear.execute).toHaveBeenCalledWith({
      tenantId: SIN_TENANT,
      tipo: 'stock_bajo',
      titulo: 'Quedan pocos: Pisco Capel 35° 1 L',
      mensaje: 'Quedan 3; el mínimo que pusiste es 6. Lo ves en Stock, en "Para reponer".',
      referenciaId: referenciaEsperada,
      // En el local donde quedaron pocos.
      sucursalId: 'local-centro',
    });
  });

  // Los eventos que ya estaban en el buzón no traen el nombre; un producto sin
  // ficha en el catálogo tampoco. El código no se muestra nunca.
  it('sin nombre dice "Un producto"', async () => {
    const ejecutar = jest.spyOn(crear, 'execute');
    handler.onModuleInit();
    const [[, callback]] = bus.subscribe.mock.calls;
    const evento = {
      eventName: 'stock.bajo-detectado',
      aggregateId: 'stock-1',
      occurredOn: new Date(),
      productoId: '58f9905c-0000-4000-8000-000000000001',
      cantidad: 3,
      minimo: 6,
    };

    await callback(evento);

    expect(ejecutar).toHaveBeenCalledWith(expect.objectContaining({ titulo: 'Quedan pocos: Un producto' }));
  });

  it('no duplica si ya existe una notificación reciente para la misma referencia', async () => {
    notificaciones.existeReciente.mockResolvedValue(true);
    handler.onModuleInit();
    const callback = bus.subscribe.mock.calls[0][1];

    await callback({
      eventName: 'stock.bajo-detectado',
      aggregateId: 'stock-1',
      occurredOn: new Date(),
      productoId: 'producto-1',
      cantidad: 3,
      minimo: 6,
    } as any);

    expect(crear.execute).not.toHaveBeenCalled();
  });

  it('dos cruces distintos del mismo producto (occurredOn distinto) no comparten referenciaId', async () => {
    handler.onModuleInit();
    const callback = bus.subscribe.mock.calls[0][1];

    await callback({
      eventName: 'stock.bajo-detectado',
      aggregateId: 'stock-1',
      occurredOn: new Date('2026-07-10T00:00:00.000Z'),
      productoId: 'producto-1',
      cantidad: 3,
      minimo: 6,
    } as any);
    await callback({
      eventName: 'stock.bajo-detectado',
      aggregateId: 'stock-1',
      occurredOn: new Date('2026-07-10T00:30:00.000Z'),
      productoId: 'producto-1',
      cantidad: 2,
      minimo: 6,
    } as any);

    const referencias = notificaciones.existeReciente.mock.calls.map((llamada) => llamada[1]);
    expect(new Set(referencias).size).toBe(2);
    expect(crear.execute).toHaveBeenCalledTimes(2);
  });
});
