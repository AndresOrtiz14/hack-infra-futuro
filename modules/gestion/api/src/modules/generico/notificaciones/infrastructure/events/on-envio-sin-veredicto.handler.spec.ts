import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocio, DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import { InMemoryNotificacionRepository } from '../persistence/in-memory/in-memory-notificacion.repository';
import { OnEnvioSinVeredictoHandler, textoDelEnvioSinVeredicto } from './on-envio-sin-veredicto.handler';

class DuenoFijo extends DuenoDelNegocioPort {
  constructor(private readonly admins: string[]) {
    super();
  }
  buscar(): Promise<DuenoDelNegocio | null> {
    return Promise.resolve(null);
  }
  administradoresActivos(): Promise<string[]> {
    return Promise.resolve(this.admins);
  }
}

/**
 * EL ENVÍO QUE EL SII NO CONTESTÓ LLEGA A LA CAMPANA DEL ADMINISTRADOR (F4.4
 * del 01-12). Antes el sobre quedaba 'sin_respuesta' con una línea en el log.
 */
describe('OnEnvioSinVeredictoHandler', () => {
  const NEGOCIO = '00000000-0000-4000-8000-000000000001';
  const ADMIN = '00000000-0000-4000-8000-0000000000aa';
  const CAJERO = '00000000-0000-4000-8000-0000000000bb';

  let notificaciones: InMemoryNotificacionRepository;

  const handlerCon = (admins: string[]) =>
    new OnEnvioSinVeredictoHandler(
      new DomainEventBus(),
      new CrearNotificacionUseCase(notificaciones, { publish: jest.fn().mockResolvedValue(undefined) }),
      new DuenoFijo(admins),
    );

  beforeEach(() => {
    notificaciones = new InMemoryNotificacionRepository();
  });

  const evento = {
    eventName: 'fiscal.envio-sin-veredicto',
    aggregateId: 'sobre-1',
    occurredOn: new Date(),
    cantidadDocumentos: 3,
    tipoSobre: 'boleta',
    // 28-11-2026 a las 14:05 en Chile (UTC-3).
    enviadoEn: '2026-11-28T17:05:00.000Z',
    trackId: '0123456789',
  };

  const avisosDe = (usuario: string) =>
    TenantContext.run(NEGOCIO, async () => await notificaciones.noLeidasPara(UniqueEntityId.desde(usuario)));

  it('le avisa al administrador qué salió, que hay que volver a consultar y el número del SII; al cajero no', async () => {
    await TenantContext.run(NEGOCIO, () => handlerCon([ADMIN]).manejar(evento));

    const [aviso] = await avisosDe(ADMIN);
    expect(aviso.titulo).toBe('El SII no ha dicho si aceptó un envío');
    expect(aviso.mensaje).toContain('Salió el 28-11 a las 14:05 con 3 boletas');
    expect(aviso.mensaje).toContain('Toca "Volver a consultar"');
    expect(aviso.mensaje).toContain('0123456789');
    expect(aviso.tipo.codigo).toBe('envio_sin_veredicto');
    expect(await avisosDe(CAJERO)).toEqual([]);
  });

  it('la doble entrega del bus deja un solo aviso', async () => {
    const handler = handlerCon([ADMIN]);
    await TenantContext.run(NEGOCIO, async () => {
      await handler.manejar(evento);
      await handler.manejar(evento);
    });

    expect(await avisosDe(ADMIN)).toHaveLength(1);
  });

  it('un documento solo, de factura, sin número de seguimiento: lo dice en singular y sin número', () => {
    const { mensaje } = textoDelEnvioSinVeredicto({ ...evento, cantidadDocumentos: 1, tipoSobre: 'dte', trackId: null });

    expect(mensaje).toContain('con un documento.');
    expect(mensaje).not.toContain('seguimiento');
  });

  it('si el SII contestó algo que no deja decidir (F4.6 y F4.8), dice qué contestó y no manda a volver a consultar', () => {
    const { titulo, mensaje } = textoDelEnvioSinVeredicto({
      ...evento,
      motivo: 'RPT: el SII dice que ese envío ya lo tenía (repetido)',
    });

    expect(titulo).toBe('Hay que revisar un envío al SII');
    expect(mensaje).toContain('El SII contestó "RPT: el SII dice que ese envío ya lo tenía (repetido)"');
    expect(mensaje).toContain('No dimos ninguno por aceptado ni por rechazado');
    expect(mensaje).not.toContain('Volver a consultar');
    expect(mensaje).toContain('0123456789');
  });
});
