import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { OnPlanPorVencerHandler } from './on-plan-por-vencer.handler';

describe('OnPlanPorVencerHandler', () => {
  const evento = (destinatarios: string[]) => ({
    eventName: 'tenant.plan-por-vencer',
    aggregateId: 'tenant-1',
    occurredOn: new Date(),
    umbral: 3,
    referenciaId: 'plan-por-vencer:2026-09-18:3',
    titulo: 'Te quedan 3 días de prueba',
    mensaje: 'Activa tu plan para seguir vendiendo después del viernes 18 de septiembre.',
    destinatarios,
  });

  function armar() {
    const subscribe = jest.fn();
    const crear = { execute: jest.fn().mockResolvedValue({ id: 'n-1', creada: true }) };
    const handler = new OnPlanPorVencerHandler(
      { subscribe } as unknown as DomainEventBus,
      crear as unknown as CrearNotificacionUseCase,
    );
    return { subscribe, crear, handler };
  }

  it('se suscribe a tenant.plan-por-vencer', () => {
    const { subscribe, handler } = armar();
    handler.onModuleInit();
    expect(subscribe).toHaveBeenCalledWith('tenant.plan-por-vencer', expect.any(Function));
  });

  it('deja una notificación a cada administrador, con su propia referencia', async () => {
    const { crear, handler } = armar();

    await handler.manejar(evento(['admin-1', 'admin-2']));

    expect(crear.execute).toHaveBeenCalledTimes(2);
    expect(crear.execute).toHaveBeenCalledWith({
      tenantId: 'tenant-1',
      tipo: 'trial_por_vencer',
      titulo: 'Te quedan 3 días de prueba',
      mensaje: 'Activa tu plan para seguir vendiendo después del viernes 18 de septiembre.',
      destinatarioId: 'admin-2',
      referenciaId: 'plan-por-vencer:2026-09-18:3:admin-2',
    });
  });

  it('sin destinatarios va para todo el negocio antes que perderse', async () => {
    const { crear, handler } = armar();

    await handler.manejar(evento([]));

    expect(crear.execute).toHaveBeenCalledWith(
      expect.objectContaining({ destinatarioId: null, referenciaId: 'plan-por-vencer:2026-09-18:3' }),
    );
  });
});
