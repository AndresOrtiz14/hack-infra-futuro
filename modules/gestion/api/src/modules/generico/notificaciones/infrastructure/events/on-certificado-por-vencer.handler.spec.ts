import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { NotificacionRepository } from '../../domain/repositories/notificacion.repository';
import { OnCertificadoPorVencerHandler } from './on-certificado-por-vencer.handler';
import { SIN_TENANT } from '@shared/infrastructure/tenant-context';

describe('OnCertificadoPorVencerHandler', () => {
  let bus: jest.Mocked<DomainEventBus>;
  let crear: jest.Mocked<CrearNotificacionUseCase>;
  let notificaciones: jest.Mocked<NotificacionRepository>;
  let handler: OnCertificadoPorVencerHandler;

  beforeEach(() => {
    bus = { subscribe: jest.fn(), publish: jest.fn(), publishStrict: jest.fn() } as any;
    crear = { execute: jest.fn() } as any;
    notificaciones = { existeReciente: jest.fn().mockResolvedValue(false) } as any;
    handler = new OnCertificadoPorVencerHandler(bus, crear, notificaciones);
  });

  it('se suscribe a certificado.por_vencer en onModuleInit', () => {
    handler.onModuleInit();
    expect(bus.subscribe).toHaveBeenCalledWith('certificado.por_vencer', expect.any(Function));
  });

  it('crea una notificación combinando el certificado y el nivel de alerta como referencia', async () => {
    handler.onModuleInit();
    const callback = bus.subscribe.mock.calls[0][1];

    await callback({
      eventName: 'certificado.por_vencer',
      aggregateId: 'cert-1',
      occurredOn: new Date(),
      rutContribuyente: '76.123.456-7',
      nivel: 15,
      diasParaVencer: 15,
    } as any);

    expect(notificaciones.existeReciente).toHaveBeenCalledWith('certificado_por_vencer', 'cert-1:15', expect.any(Number));
    expect(crear.execute).toHaveBeenCalledWith({
      tenantId: SIN_TENANT,
      tipo: 'certificado_por_vencer',
      titulo: 'El certificado digital expira pronto',
      mensaje: 'RUT 76.123.456-7: vence en 15 días.',
      referenciaId: 'cert-1:15',
    });
  });

  it('no duplica si ya existe una notificación reciente para el mismo certificado y nivel', async () => {
    notificaciones.existeReciente.mockResolvedValue(true);
    handler.onModuleInit();
    const callback = bus.subscribe.mock.calls[0][1];

    await callback({
      eventName: 'certificado.por_vencer',
      aggregateId: 'cert-1',
      occurredOn: new Date(),
      rutContribuyente: '76.123.456-7',
      nivel: 15,
      diasParaVencer: 15,
    } as any);

    expect(crear.execute).not.toHaveBeenCalled();
  });
});
