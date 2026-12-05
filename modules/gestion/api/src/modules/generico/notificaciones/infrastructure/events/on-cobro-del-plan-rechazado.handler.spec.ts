import { CorreoASalir, CorreoPort } from '@shared/application/correo.port';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocio, DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import { InMemoryNotificacionRepository } from '../persistence/in-memory/in-memory-notificacion.repository';
import { OnCobroDelPlanRechazadoHandler } from './on-cobro-del-plan-rechazado.handler';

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
 * LA TARJETA RECHAZADA LLEGA A LA CAMPANA Y AL CORREO DEL DUEÑO (O3-CA3), CON
 * HASTA CUÁNDO PUEDE SEGUIR VENDIENDO Y DÓNDE CAMBIAR LA TARJETA.
 */
describe('OnCobroDelPlanRechazadoHandler', () => {
  const NEGOCIO = '00000000-0000-4000-8000-000000000001';
  const DUENO: DuenoDelNegocio = {
    correo: 'rosa@losaromos.cl',
    nombreNegocio: 'Almacén Los Aromos',
    subdominio: 'losaromos',
  };
  const EVENTO = {
    eventName: 'suscripcion.cobro_rechazado',
    aggregateId: 'la-suscripcion',
    occurredOn: new Date('2026-09-22T14:00:00Z'),
    negocioId: NEGOCIO,
    plan: 'inicio',
    referenciaDelCobro: 'importe-7',
    monto: 39990,
    ultimos4: '4242',
    cubiertoHasta: new Date('2026-10-05T03:00:00Z'),
  };

  let notificaciones: InMemoryNotificacionRepository;
  let correo: CorreoAnotado;
  let dueno: DuenoFijo;

  function handlerCon(elDueno: DuenoDelNegocio | null = DUENO, admins: string[] = ['un-administrador']) {
    notificaciones = new InMemoryNotificacionRepository();
    correo = new CorreoAnotado();
    dueno = new DuenoFijo(elDueno, admins);
    const bus = new DomainEventBus();
    const handler = new OnCobroDelPlanRechazadoHandler(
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

  const avisosDelNegocio = () => avisosPara('un-administrador');

  it('deja el aviso en la campana y le escribe al dueño con el enlace a la pestaña Plan', async () => {
    const { bus } = handlerCon();

    await bus.publish([EVENTO]);

    expect(await avisosDelNegocio()).toEqual([
      {
        tipo: 'cobro_rechazado',
        titulo: 'No pudimos cobrar tu plan a la tarjeta terminada en 4242',
        mensaje:
          'El cobro mensual de $39.990 del plan HiGestio lo rechazó tu tarjeta. Tu plan está pagado hasta el ' +
          'lunes 5 de octubre, y después pasa a modo consulta: vas a poder mirar y bajar todo, pero no vender. ' +
          'Cambia la tarjeta en Configuración, pestaña Plan, y el cobro se vuelve a intentar solo.',
      },
    ]);
    expect(correo.enviados).toHaveLength(1);
    expect(correo.enviados[0]).toMatchObject({
      para: 'rosa@losaromos.cl',
      asunto: 'No pudimos cobrar tu plan a la tarjeta terminada en 4242 en HiGestio',
    });
    expect(correo.enviados[0].texto).toContain('https://losaromos.higestio.com/configuracion?pestana=plan');
  });

  it('si el cobro rechazado era el del año, lo dice', async () => {
    const { bus } = handlerCon();

    const delAnio = { ...EVENTO, monto: 399900, periodicidad: 'anual' };
    await bus.publish([delAnio]);

    const [aviso] = await avisosDelNegocio();
    expect(aviso.mensaje).toMatch(/^El cobro anual de \$399\.900 del plan HiGestio lo rechazó tu tarjeta\./);
  });

  it('si lo rechazado son los adicionales, no dice que el plan se corta', async () => {
    const { bus } = handlerCon();

    const deAdicionales = { ...EVENTO, concepto: 'adicionales', cubiertoHasta: null };
    await bus.publish([deAdicionales]);

    const [aviso] = await avisosDelNegocio();
    expect(aviso.titulo).toContain('tus adicionales');
    expect(aviso.mensaje).toContain('quedaron en cero');
    expect(aviso.mensaje).toContain('No sacamos a nadie');
    expect(aviso.mensaje).not.toContain('modo consulta');
  });

  it('el dueño se busca en el negocio del evento y no en el de quien publica', async () => {
    const { handler } = handlerCon();

    await TenantContext.run('00000000-0000-4000-8000-0000000000ff', () => handler.manejar(EVENTO));

    expect(dueno.negocioVisto).toBe(NEGOCIO);
    expect(dueno.negocioDeLosAdmins).toBe(NEGOCIO);
  });

  /**
   * La tarjeta del plan es del que puede pagar: al cajero del turno no le
   * corresponde saber que el cobro del dueño rebotó, ni en qué tarjeta.
   */
  it('el aviso es para los administradores y el cajero no lo ve', async () => {
    const { handler } = handlerCon(DUENO, ['admin-1', 'admin-2']);

    await handler.manejar(EVENTO);

    expect(await avisosPara('admin-1')).toHaveLength(1);
    expect(await avisosPara('admin-2')).toHaveLength(1);
    expect(await avisosPara('un-cajero')).toEqual([]);
    // Dos administradores, un solo correo al dueño.
    expect(correo.enviados).toHaveLength(1);
  });

  it('sin administradores activos el aviso queda para todo el negocio antes que perderse', async () => {
    const { handler } = handlerCon(DUENO, []);

    await handler.manejar(EVENTO);

    expect(await avisosPara('un-cajero')).toHaveLength(1);
  });

  it('el mismo rechazo entregado dos veces no repite ni el aviso ni el correo', async () => {
    const { handler } = handlerCon();

    await handler.manejar(EVENTO);
    await handler.manejar(EVENTO);

    expect(await avisosDelNegocio()).toHaveLength(1);
    expect(correo.enviados).toHaveLength(1);
  });

  it('sin correo del dueño, el aviso queda en la campana igual', async () => {
    const { handler } = handlerCon(null);

    await handler.manejar(EVENTO);

    expect(await avisosDelNegocio()).toHaveLength(1);
    expect(correo.enviados).toHaveLength(0);
  });

  it('si el correo falla, no revienta: el aviso ya está en la campana', async () => {
    const { handler } = handlerCon();
    correo.falla = true;

    await expect(handler.manejar(EVENTO)).resolves.toBeUndefined();

    expect(await avisosDelNegocio()).toHaveLength(1);
  });

  it('sin detalle del cobro igual avisa, sin inventar monto ni fecha', async () => {
    const { handler } = handlerCon();

    await handler.manejar({ ...EVENTO, referenciaDelCobro: null, monto: null, ultimos4: null, cubiertoHasta: null });

    expect(await avisosDelNegocio()).toEqual([
      {
        tipo: 'cobro_rechazado',
        titulo: 'No pudimos cobrar tu plan',
        mensaje:
          'El cobro mensual del plan HiGestio lo rechazó tu tarjeta. Tu plan sigue andando por ahora, pero se corta ' +
          'si el cobro no sale. Cambia la tarjeta en Configuración, pestaña Plan, y el cobro se vuelve a ' +
          'intentar solo.',
      },
    ]);
  });
});
