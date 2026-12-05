import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { NotificacionRepository } from '../../domain/repositories/notificacion.repository';
import { OnCafPorVencerHandler } from './on-caf-por-vencer.handler';
import { SIN_TENANT } from '@shared/infrastructure/tenant-context';

describe('OnCafPorVencerHandler', () => {
  let bus: jest.Mocked<DomainEventBus>;
  let crear: jest.Mocked<CrearNotificacionUseCase>;
  let notificaciones: jest.Mocked<NotificacionRepository>;
  let handler: OnCafPorVencerHandler;

  beforeEach(() => {
    bus = { subscribe: jest.fn(), publish: jest.fn(), publishStrict: jest.fn() } as any;
    crear = { execute: jest.fn() } as any;
    notificaciones = { existeReciente: jest.fn().mockResolvedValue(false) } as any;
    handler = new OnCafPorVencerHandler(bus, crear, notificaciones);
  });

  it('se suscribe a caf.por_vencer en onModuleInit', () => {
    handler.onModuleInit();
    expect(bus.subscribe).toHaveBeenCalledWith('caf.por_vencer', expect.any(Function));
  });

  it('crea una notificación combinando el CAF y el nivel de alerta como referencia', async () => {
    handler.onModuleInit();
    const callback = bus.subscribe.mock.calls[0][1];

    await callback({
      eventName: 'caf.por_vencer',
      aggregateId: 'caf-1',
      occurredOn: new Date(),
      tipoDte: 33,
      nivel: 30,
      diasParaVencer: 30,
      foliosDisponibles: 120,
    } as any);

    expect(notificaciones.existeReciente).toHaveBeenCalledWith('caf_por_vencer', 'caf-1:30', expect.any(Number));
    expect(crear.execute).toHaveBeenCalledWith({
      tenantId: SIN_TENANT,
      tipo: 'caf_por_vencer',
      titulo: 'Los folios de factura electrónica vencen en 30 días',
      mensaje: 'Quedan 120 folios de factura electrónica sin usar. Pide folios nuevos al SII antes de que venzan.',
      referenciaId: 'caf-1:30',
    });
  });

  it('los folios de BOLETA se avisan como boleta, no como "facturas" ni "Tipo DTE 39"', async () => {
    handler.onModuleInit();
    const callback = bus.subscribe.mock.calls[0][1];

    await callback({
      eventName: 'caf.por_vencer',
      aggregateId: 'caf-2',
      occurredOn: new Date(),
      tipoDte: 39,
      nivel: 15,
      diasParaVencer: 15,
      foliosDisponibles: 800,
    } as DomainEvent);

    const { titulo, mensaje } = crear.execute.mock.calls[0][0];
    expect(titulo).toBe('Los folios de boleta electrónica vencen en 15 días');
    expect(`${titulo} ${mensaje}`).not.toMatch(/factura|Tipo DTE/);
  });

  it('no duplica si ya existe una notificación reciente para el mismo CAF y nivel', async () => {
    notificaciones.existeReciente.mockResolvedValue(true);
    handler.onModuleInit();
    const callback = bus.subscribe.mock.calls[0][1];

    await callback({
      eventName: 'caf.por_vencer',
      aggregateId: 'caf-1',
      occurredOn: new Date(),
      tipoDte: 33,
      nivel: 30,
      diasParaVencer: 30,
      foliosDisponibles: 120,
    } as any);

    expect(crear.execute).not.toHaveBeenCalled();
  });
});
