import { CorreoASalir, CorreoPort } from '@shared/application/correo.port';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocio, DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import { InMemoryNotificacionRepository } from '../persistence/in-memory/in-memory-notificacion.repository';
import { OnCertificadoVencidoHandler } from './on-certificado-vencido.handler';

class CorreoAnotado extends CorreoPort {
  enviados: CorreoASalir[] = [];
  estaConfigurado(): boolean {
    return true;
  }
  enviar(correo: CorreoASalir): Promise<void> {
    this.enviados.push(correo);
    return Promise.resolve();
  }
}

class DuenoFijo extends DuenoDelNegocioPort {
  constructor(private readonly admins: string[]) {
    super();
  }
  buscar(): Promise<DuenoDelNegocio | null> {
    return Promise.resolve({ correo: 'claudio@minimarket.cl', nombreNegocio: 'Minimarket Don Claudio', subdominio: 'donclaudio' });
  }
  administradoresActivos(): Promise<string[]> {
    return Promise.resolve(this.admins);
  }
}

/**
 * EL CERTIFICADO VENCIDO LLEGA A LA CAMPANA DE CADA ADMINISTRADOR Y AL CORREO
 * DEL DUEÑO, el día que vence y cada día después.
 */
describe('OnCertificadoVencidoHandler', () => {
  const NEGOCIO = '00000000-0000-4000-8000-000000000001';
  const ADMIN = '00000000-0000-4000-8000-0000000000aa';
  const CAJERO = '00000000-0000-4000-8000-0000000000bb';
  // 20-10-2026 a las 15:00 en Chile (UTC-3 en primavera).
  const VENCE = '2026-10-20T18:00:00.000Z';

  let notificaciones: InMemoryNotificacionRepository;
  let correo: CorreoAnotado;
  let handler: OnCertificadoVencidoHandler;

  beforeEach(() => {
    notificaciones = new InMemoryNotificacionRepository();
    correo = new CorreoAnotado();
    handler = new OnCertificadoVencidoHandler(
      new DomainEventBus(),
      new CrearNotificacionUseCase(notificaciones, { publish: jest.fn().mockResolvedValue(undefined) }),
      new DuenoFijo([ADMIN]),
      correo,
    );
  });

  const evento = (occurredOn: string, yaVencio: boolean) =>
    ({
      eventName: 'certificado.vencido',
      aggregateId: 'cert-1',
      occurredOn: new Date(occurredOn),
      rutContribuyente: '76123456-0',
      venceEl: VENCE,
      yaVencio,
    }) as const;

  const avisosDe = (usuario: string) =>
    TenantContext.run(NEGOCIO, async () =>
      (await notificaciones.noLeidasPara(UniqueEntityId.desde(usuario))).map((n) => n.titulo),
    );

  it('el día que vence: "vence hoy a las 15:00", al administrador y por correo', async () => {
    // Medianoche y cinco del 20 en Chile.
    await TenantContext.run(NEGOCIO, () => handler.manejar(evento('2026-10-20T03:05:00.000Z', false)));

    expect(await avisosDe(ADMIN)).toEqual(['Tu certificado digital vence hoy']);
    expect(await avisosDe(CAJERO)).toEqual([]);
    expect(correo.enviados).toHaveLength(1);
    expect(correo.enviados[0].texto).toContain('Vence hoy a las 15:00');
    expect(correo.enviados[0].texto).toContain('https://donclaudio.higestio.com/configuracion?pestana=sii');
  });

  it('vencido, avisa cada día, y la doble entrega del mismo día no lo repite', async () => {
    await TenantContext.run(NEGOCIO, async () => {
      await handler.manejar(evento('2026-10-21T03:05:00.000Z', true));
      await handler.manejar(evento('2026-10-21T03:06:00.000Z', true)); // la misma, por el buzón
      await handler.manejar(evento('2026-10-22T03:05:00.000Z', true));
    });

    expect(await avisosDe(ADMIN)).toEqual(['Tu certificado digital venció', 'Tu certificado digital venció']);
    expect(correo.enviados).toHaveLength(2);
    expect(correo.enviados[0].texto).toContain('Venció el 20-10-2026');
  });
});
