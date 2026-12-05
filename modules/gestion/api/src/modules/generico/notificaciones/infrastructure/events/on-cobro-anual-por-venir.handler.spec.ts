import { CorreoASalir, CorreoPort } from '@shared/application/correo.port';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocio, DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import { InMemoryNotificacionRepository } from '../persistence/in-memory/in-memory-notificacion.repository';
import { OnCobroAnualPorVenirHandler } from './on-cobro-anual-por-venir.handler';

class CorreoAnotado extends CorreoPort {
  enviados: CorreoASalir[] = [];
  falla = false;
  estaConfigurado(): boolean {
    return true;
  }
  enviar(correo: CorreoASalir): Promise<void> {
    if (this.falla) return Promise.reject(new Error('Resend no contesta'));
    this.enviados.push(correo);
    return Promise.resolve();
  }
}

class DuenoFijo extends DuenoDelNegocioPort {
  negocioVisto: string | null = null;
  negocioDeLosAdmins: string | null = null;
  constructor(
    private readonly dueno: DuenoDelNegocio | null,
    private readonly admins: string[] = ['un-administrador'],
  ) {
    super();
  }
  buscar(): Promise<DuenoDelNegocio | null> {
    this.negocioVisto = TenantContext.currentTenantId();
    return Promise.resolve(this.dueno);
  }
  administradoresActivos(): Promise<string[]> {
    this.negocioDeLosAdmins = TenantContext.currentTenantId();
    return Promise.resolve(this.admins);
  }
}

/**
 * SE VIENE EL COBRO DEL AÑO: SIETE DÍAS ANTES LLEGA A LA CAMPANA Y AL CORREO
 * DEL DUEÑO, CON EL DÍA, EL MONTO Y LA TARJETA (11-10-2026).
 */
describe('OnCobroAnualPorVenirHandler', () => {
  const NEGOCIO = '00000000-0000-4000-8000-000000000001';
  const DUENO: DuenoDelNegocio = {
    correo: 'rosa@losaromos.cl',
    nombreNegocio: 'Almacén Los Aromos',
    subdominio: 'losaromos',
  };
  // El 24 de noviembre a las 00:00 de Chile.
  const RENOVACION = {
    eventName: 'suscripcion.cobro_anual_por_venir',
    aggregateId: 'la-suscripcion',
    occurredOn: new Date('2026-11-17T14:00:00Z'),
    negocioId: NEGOCIO,
    plan: 'inicio',
    monto: 399900,
    cobraEl: new Date('2026-11-24T03:00:00Z'),
    ultimos4: '4242',
    esElPrimero: false,
  };

  let notificaciones: InMemoryNotificacionRepository;
  let correo: CorreoAnotado;
  let dueno: DuenoFijo;

  function handlerCon(elDueno: DuenoDelNegocio | null = DUENO, admins: string[] = ['un-administrador']) {
    notificaciones = new InMemoryNotificacionRepository();
    correo = new CorreoAnotado();
    dueno = new DuenoFijo(elDueno, admins);
    const bus = new DomainEventBus();
    const handler = new OnCobroAnualPorVenirHandler(
      bus,
      new CrearNotificacionUseCase(notificaciones, { publish: jest.fn().mockResolvedValue(undefined) }),
      dueno,
      correo,
    );
    handler.onModuleInit();
    return { handler, bus };
  }

  const avisosPara = (usuarioId: string) =>
    TenantContext.run(NEGOCIO, async () =>
      (await notificaciones.noLeidasPara(UniqueEntityId.desde(usuarioId))).map((n) => ({
        tipo: n.tipo.codigo,
        titulo: n.titulo,
        mensaje: n.mensaje,
      })),
    );

  it('la renovación: el día, el monto del año y la tarjeta, en la campana y en el correo', async () => {
    const { bus } = handlerCon();

    await bus.publish([RENOVACION]);

    expect(await avisosPara('un-administrador')).toEqual([
      {
        tipo: 'cobro_anual_por_venir',
        titulo: 'Tu plan anual se renueva el martes 24 de noviembre',
        mensaje:
          'Ese día se cobran $399.900 a tu tarjeta terminada en 4242 por un año más del plan HiGestio. ' +
          'Si quieres cambiar la tarjeta o cancelar, hazlo antes en Configuración, pestaña Plan.',
      },
    ]);
    expect(correo.enviados).toHaveLength(1);
    expect(correo.enviados[0]).toMatchObject({
      para: 'rosa@losaromos.cl',
      asunto: 'Tu plan anual se renueva el martes 24 de noviembre en HiGestio',
    });
    expect(correo.enviados[0].texto).toContain('https://losaromos.higestio.com/configuracion?pestana=plan');
  });

  it('el primer año, al terminar el mes gratis, lo dice así', async () => {
    const { bus } = handlerCon();

    const primerAnio = { ...RENOVACION, esElPrimero: true };
    await bus.publish([primerAnio]);

    const [aviso] = await avisosPara('un-administrador');
    expect(aviso.titulo).toBe('Tu mes gratis termina el martes 24 de noviembre');
    expect(aviso.mensaje).toContain('por el primer año del plan HiGestio');
  });

  it('el mismo cobro avisado dos veces deja un aviso y un correo', async () => {
    const { bus } = handlerCon();

    await bus.publish([RENOVACION]);
    await bus.publish([RENOVACION]);

    expect(await avisosPara('un-administrador')).toHaveLength(1);
    expect(correo.enviados).toHaveLength(1);
  });

  it('es para los administradores, en el negocio del evento, y el cajero no lo ve', async () => {
    const { handler } = handlerCon(DUENO, ['admin-1', 'admin-2']);

    await TenantContext.run('00000000-0000-4000-8000-0000000000ff', () => handler.manejar(RENOVACION));

    expect(dueno.negocioVisto).toBe(NEGOCIO);
    expect(await avisosPara('admin-1')).toHaveLength(1);
    expect(await avisosPara('admin-2')).toHaveLength(1);
    expect(await avisosPara('un-cajero')).toEqual([]);
    expect(correo.enviados).toHaveLength(1);
  });

  it('si el correo falla, el aviso en la campana queda igual', async () => {
    const { bus } = handlerCon();
    correo.falla = true;

    await bus.publish([RENOVACION]);

    expect(await avisosPara('un-administrador')).toHaveLength(1);
  });

  it('ningún texto usa guiones', async () => {
    const { bus } = handlerCon();
    const primerAnio = { ...RENOVACION, aggregateId: 'otra', esElPrimero: true };
    await bus.publish([RENOVACION, primerAnio]);
    for (const aviso of await avisosPara('un-administrador')) {
      expect(`${aviso.titulo} ${aviso.mensaje}`).not.toMatch(/[-–—]/);
    }
  });
});
