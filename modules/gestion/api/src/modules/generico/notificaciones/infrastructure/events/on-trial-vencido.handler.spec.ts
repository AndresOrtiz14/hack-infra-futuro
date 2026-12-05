import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { NotificacionRepository } from '../../domain/repositories/notificacion.repository';
import { PruebaDelNegocioPort } from '../../application/ports/prueba-del-negocio.port';
import { OnTrialVencidoHandler } from './on-trial-vencido.handler';

describe('OnTrialVencidoHandler', () => {
  let bus: jest.Mocked<DomainEventBus>;
  let crear: jest.Mocked<CrearNotificacionUseCase>;
  let notificaciones: jest.Mocked<NotificacionRepository>;
  let quedoSinPlan: jest.Mock<Promise<boolean>, [string]>;
  let handler: OnTrialVencidoHandler;

  beforeEach(() => {
    bus = { subscribe: jest.fn(), publish: jest.fn(), publishStrict: jest.fn() } as any;
    crear = { execute: jest.fn() } as any;
    notificaciones = { existeReciente: jest.fn().mockResolvedValue(false) } as any;
    quedoSinPlan = jest.fn<Promise<boolean>, [string]>().mockResolvedValue(true);
    const prueba: PruebaDelNegocioPort = { quedoSinPlanPorLaPrueba: quedoSinPlan };
    handler = new OnTrialVencidoHandler(bus, crear, notificaciones, prueba);
  });

  it('se suscribe a tenant.trial-vencido en onModuleInit', () => {
    handler.onModuleInit();
    expect(bus.subscribe).toHaveBeenCalledWith('tenant.trial-vencido', expect.any(Function));
  });

  it('avisa que se terminó la prueba, con la fecha en Chile y qué hacer', async () => {
    handler.onModuleInit();
    const callback = bus.subscribe.mock.calls[0][1];

    await callback({
      eventName: 'tenant.trial-vencido',
      aggregateId: 'tenant-1',
      occurredOn: new Date(),
      trialHasta: new Date('2026-07-01T00:00:00Z'),
    } as any);

    expect(notificaciones.existeReciente).toHaveBeenCalledWith('trial_por_vencer', 'tenant-1', expect.any(Number));
    expect(crear.execute).toHaveBeenCalledWith({
      tenantId: 'tenant-1',
      tipo: 'trial_por_vencer',
      titulo: 'Se terminó tu prueba gratis',
      // Medianoche UTC del 1 de julio todavía es 30 de junio en Chile.
      mensaje: 'Tu prueba venció el 30-06-2026. Para seguir vendiendo, elige tu plan.',
      referenciaId: 'tenant-1',
    });
  });

  it('no duplica si ya existe una notificación reciente para el mismo tenant', async () => {
    notificaciones.existeReciente.mockResolvedValue(true);
    handler.onModuleInit();
    const callback = bus.subscribe.mock.calls[0][1];

    await callback({
      eventName: 'tenant.trial-vencido',
      aggregateId: 'tenant-1',
      occurredOn: new Date(),
      trialHasta: new Date('2026-07-01T00:00:00Z'),
    } as any);

    expect(crear.execute).not.toHaveBeenCalled();
  });

  // sanandres (plan Pyme, activo) recibió "Se terminó tu prueba gratis": el
  // evento salió cuando estaba en prueba y el aviso no miraba cómo estaba el
  // negocio al llegar. Activado a mano o pagando, ya no le toca.
  it('no avisa al negocio que ya no está con la prueba vencida (activado a mano o pagando)', async () => {
    quedoSinPlan.mockResolvedValue(false);
    const ejecutar = jest.spyOn(crear, 'execute');
    handler.onModuleInit();
    const [[, callback]] = bus.subscribe.mock.calls;
    const evento = {
      eventName: 'tenant.trial-vencido',
      aggregateId: 'tenant-1',
      occurredOn: new Date(),
      trialHasta: new Date('2026-07-01T00:00:00Z'),
    };

    await callback(evento);

    expect(quedoSinPlan).toHaveBeenCalledWith('tenant-1');
    expect(ejecutar).not.toHaveBeenCalled();
  });
});
