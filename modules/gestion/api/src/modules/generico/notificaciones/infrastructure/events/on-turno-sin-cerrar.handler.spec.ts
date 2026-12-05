import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { NotificacionRepository } from '../../domain/repositories/notificacion.repository';
import { OnTurnoSinCerrarHandler } from './on-turno-sin-cerrar.handler';
import { SIN_TENANT } from '@shared/infrastructure/tenant-context';

/** C5-RF2: el evento del cron se vuelve un aviso al dueño, y dos entregas no hacen dos avisos. */
describe('OnTurnoSinCerrarHandler', () => {
  let bus: jest.Mocked<DomainEventBus>;
  let crear: jest.Mocked<CrearNotificacionUseCase>;
  let notificaciones: jest.Mocked<NotificacionRepository>;
  let handler: OnTurnoSinCerrarHandler;

  const evento = {
    eventName: 'caja.turno-sin-cerrar',
    aggregateId: 'cierre-1',
    occurredOn: new Date(),
    sucursalId: 'suc-1',
    local: 'Casa matriz',
    horaDeCierre: '22:00',
    horaActual: '22:45',
  } as any;

  beforeEach(() => {
    bus = { subscribe: jest.fn(), publish: jest.fn(), publishStrict: jest.fn() } as any;
    crear = { execute: jest.fn() } as any;
    notificaciones = { existeReciente: jest.fn().mockResolvedValue(false) } as any;
    handler = new OnTurnoSinCerrarHandler(bus, crear, notificaciones);
  });

  it('se suscribe a caja.turno-sin-cerrar', () => {
    handler.onModuleInit();
    expect(bus.subscribe).toHaveBeenCalledWith('caja.turno-sin-cerrar', expect.any(Function));
  });

  it('convierte el evento en el aviso "La caja de {local} sigue abierta y son las {hora}"', async () => {
    await handler.manejar(evento);
    expect(crear.execute).toHaveBeenCalledWith({
      tenantId: SIN_TENANT,
      tipo: 'caja_sin_cerrar',
      titulo: 'La caja de Casa matriz sigue abierta y son las 22:45',
      mensaje: 'El local cierra a las 22:00. Cierra la caja para que el día quede cuadrado.',
      referenciaId: 'turno-sin-cerrar:cierre-1',
      // Se ve en ese local, o mirando todos.
      sucursalId: 'suc-1',
    });
  });

  it('dos entregas del mismo evento no crean dos avisos', async () => {
    notificaciones.existeReciente.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await handler.manejar(evento);
    await handler.manejar(evento);
    expect(crear.execute).toHaveBeenCalledTimes(1);
    expect(notificaciones.existeReciente).toHaveBeenCalledWith('caja_sin_cerrar', 'turno-sin-cerrar:cierre-1', 24 * 60);
  });
});
