import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CorreoASalir, CorreoPort } from '@shared/application/correo.port';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { Tenant } from '../../domain/entities/tenant.entity';
import { Dominio } from '../../domain/entities/dominio.entity';
import { PlanPorVencer } from '../../domain/events/plan-por-vencer.event';
import { EstadoTenant } from '../../domain/value-objects/estado-tenant.vo';
import { Plan } from '../../domain/value-objects/plan.vo';
import { Rubro } from '../../domain/value-objects/rubro.vo';
import { Subdominio } from '../../domain/value-objects/subdominio.vo';
import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { SinPasarelaAdapter } from '../../infrastructure/adapters/sin-pasarela.adapter';
import { AvisosDelPlanPort } from '../ports/avisos-del-plan.port';
import { CobroDelPlanPort } from '../ports/cobro-del-plan.port';
import { AvisarVencimientoDelPlanUseCase } from './avisar-vencimiento-del-plan.use-case';

// Martes 15 de septiembre de 2026, mediodía en Chile.
const HOY = new Date('2026-09-15T15:00:00.000Z');
const MS_POR_DIA = 24 * 60 * 60 * 1000;
const enDias = (dias: number) => new Date(HOY.getTime() + dias * MS_POR_DIA);

const scopeSinCambiarContexto = {
  ejecutarEn: <T,>(_tenantId: string, trabajo: () => Promise<T>) => trabajo(),
};

class AvisosDePrueba extends AvisosDelPlanPort {
  correo: string | null = 'dueno@almacen.cl';

  administradoresActivos(): Promise<string[]> {
    return Promise.resolve(['admin-1']);
  }

  correoDelDueno(): Promise<string | null> {
    return Promise.resolve(this.correo);
  }
}

class CorreoDePrueba extends CorreoPort {
  readonly enviados: CorreoASalir[] = [];
  falla = false;

  enviar(correo: CorreoASalir): Promise<void> {
    if (this.falla) return Promise.reject(new Error('Resend no contesta'));
    this.enviados.push(correo);
    return Promise.resolve();
  }

  // El puerto de `main` pregunta también si la instalación manda correos.
  estaConfigurado(): boolean {
    return true;
  }
}

function negocio(props: { estado: EstadoTenant; trialHasta: Date | null; pagadoHasta?: Date | null }): Tenant {
  return Tenant.desdePersistencia(
    {
      nombre: 'Almacén <Rosa>',
      subdominio: Subdominio.crear('almacen-rosa'),
      rut: null,
      rubro: Rubro.ALMACEN,
      plan: Plan.INICIO,
      dominios: [Dominio.crear('almacen-rosa.higestio.com', true)],
      ...props,
    },
    UniqueEntityId.crear(),
  );
}

describe('AvisarVencimientoDelPlan (O2-RF8)', () => {
  let tenants: InMemoryTenantRepository;
  let avisos: AvisosDePrueba;
  let correo: CorreoDePrueba;
  let publisher: InMemoryEventPublisher;

  beforeEach(() => {
    tenants = new InMemoryTenantRepository();
    avisos = new AvisosDePrueba();
    correo = new CorreoDePrueba();
    publisher = new InMemoryEventPublisher();
  });

  const avisar = (cobro: CobroDelPlanPort = new SinPasarelaAdapter(), hoy = HOY) =>
    new AvisarVencimientoDelPlanUseCase(
      tenants,
      cobro,
      avisos,
      correo,
      publisher,
      scopeSinCambiarContexto,
      () => 3,
    ).execute({ hoy });

  const avisosPublicados = () => publisher.publicados.filter((e): e is PlanPorVencer => e instanceof PlanPorVencer);

  it('O2-CA4 · prueba que vence en 3 días: sale un aviso para los admins y un correo; otra corrida no los repite', async () => {
    const tenant = negocio({ estado: EstadoTenant.TRIAL, trialHasta: enDias(3) });
    await tenants.guardar(tenant);

    const primera = await avisar();
    const segunda = await avisar();

    expect(primera.avisados).toBe(1);
    expect(segunda.avisados).toBe(0);
    expect(avisosPublicados()).toHaveLength(1);
    expect(avisosPublicados()[0]).toMatchObject({
      eventName: 'tenant.plan-por-vencer',
      aggregateId: tenant.id.toString(),
      umbral: 3,
      titulo: 'Te quedan 3 días de prueba',
      referenciaId: 'plan-por-vencer:2026-09-18:3',
      destinatarios: ['admin-1'],
    });
    expect(correo.enviados).toHaveLength(1);
    expect(correo.enviados[0]).toMatchObject({ para: 'dueno@almacen.cl', asunto: 'Te quedan 3 días de prueba en HiGestio' });
    expect(correo.enviados[0].texto).toContain('https://almacen-rosa.higestio.com/configuracion?pestana=plan');
    expect(tenant.ultimoUmbralAvisado).toBe(3);
  });

  it('al día siguiente (a 2 días) no toca nada, y a 1 día sale el de 1', async () => {
    const tenant = negocio({ estado: EstadoTenant.TRIAL, trialHasta: enDias(3) });
    await tenants.guardar(tenant);
    await avisar();

    expect((await avisar(undefined, enDias(1))).avisados).toBe(0);
    expect((await avisar(undefined, enDias(2))).avisados).toBe(1);
    expect(avisosPublicados().map((n) => n.titulo)).toEqual(['Te quedan 3 días de prueba', 'Tu prueba termina mañana']);
  });

  it('con más de 7 días no avisa', async () => {
    await tenants.guardar(negocio({ estado: EstadoTenant.TRIAL, trialHasta: enDias(9) }));
    expect((await avisar()).avisados).toBe(0);
  });

  it('DON CLAUDIO (activo sin pagado hasta) no recibe avisos', async () => {
    await tenants.guardar(negocio({ estado: EstadoTenant.ACTIVO, trialHasta: enDias(-60), pagadoHasta: null }));
    expect((await avisar()).avisados).toBe(0);
  });

  it('lo pagado que vence hoy avisa con sus 30 días de gracia y desde cuándo solo se vende (02-11-2026)', async () => {
    await tenants.guardar(negocio({ estado: EstadoTenant.ACTIVO, trialHasta: null, pagadoHasta: enDias(0.1) }));

    await avisar();

    expect(avisosPublicados()[0].titulo).toBe('Tu plan vence hoy');
    expect(avisosPublicados()[0].mensaje).toBe(
      'Tienes hasta el jueves 15 de octubre para renovar tu plan, y tus boletas siguen saliendo hasta ese día. ' +
        'Desde el miércoles 30 de septiembre solo vas a poder vender; después del jueves 15 de octubre, mirar y bajar todo.',
    );
  });

  // Auditoría 19-10: con la tarjeta rebotada, Flow sigue reintentando; la
  // gracia se alarga y el aviso lo dice.
  it('con la tarjeta rebotada y la pasarela reintentando, el aviso lo explica y dice desde cuándo solo se vende', async () => {
    await tenants.guardar(negocio({ estado: EstadoTenant.ACTIVO, trialHasta: null, pagadoHasta: enDias(0.1) }));
    const rebotada: CobroDelPlanPort = {
      consultar: () =>
        Promise.resolve({ pasarela: 'flow', suscripcion: { estado: 'con_problemas', periodicidad: 'mensual', tarjeta: null, proximoCobro: null, mesGratisHasta: null } }),
    };

    await new AvisarVencimientoDelPlanUseCase(tenants, rebotada, avisos, correo, publisher, scopeSinCambiarContexto, () => 3, () => 7).execute({
      hoy: HOY,
    });

    expect(avisosPublicados()[0].mensaje).toMatch(
      /^Tu tarjeta rechazó el cobro y lo seguimos intentando: puedes seguir vendiendo hasta el jueves 15 de octubre\. Desde el miércoles 30 de septiembre, eso sí, solo vas a poder vender\./,
    );
  });

  // #159 de la lista del 29-11: al que pagó y no renueva no le llegaba nada
  // después del día que vencía.
  describe('después de vencer lo pagado', () => {
    const pagado = (pagadoHasta: Date, estado = EstadoTenant.ACTIVO, ultimoUmbralAvisado: number | null = 0) => {
      const tenant = negocio({ estado, trialHasta: null, pagadoHasta });
      (tenant as unknown as { props: { ultimoUmbralAvisado: number | null } }).props.ultimoUmbralAvisado = ultimoUmbralAvisado;
      return tenant;
    };

    it('el día 15 avisa que solo puede vender, por la campana y por correo, una sola vez', async () => {
      const tenant = pagado(enDias(-15));
      await tenants.guardar(tenant);

      const primera = await avisar();
      const segunda = await avisar(undefined, enDias(1));

      expect([primera.avisados, segunda.avisados]).toEqual([1, 0]);
      expect(avisosPublicados()).toHaveLength(1);
      expect(avisosPublicados()[0]).toMatchObject({ umbral: -15, titulo: 'Tu plan venció: ahora solo puedes vender' });
      expect(avisosPublicados()[0].mensaje).toBe(
        'Tu plan venció el lunes 31 de agosto y no se ha renovado. Desde el martes 15 de septiembre solo puedes vender, ' +
          'emitir boletas y cobrar; productos, stock, compras y configuración esperan el pago. ' +
          'Después del miércoles 30 de septiembre vas a poder mirar y bajar todo, pero no vender.',
      );
      expect(correo.enviados).toHaveLength(1);
      expect(correo.enviados[0].asunto).toBe('Tu plan venció: ahora solo puedes vender en HiGestio');
      expect(tenant.ultimoUmbralAvisado).toBe(-15);
    });

    it('el día 30, ya en modo consulta, avisa una sola vez', async () => {
      const tenant = pagado(enDias(-30), EstadoTenant.SOLO_LECTURA, -15);
      await tenants.guardar(tenant);

      const primera = await avisar();
      const segunda = await avisar(undefined, enDias(1));

      expect([primera.avisados, segunda.avisados]).toEqual([1, 0]);
      expect(avisosPublicados()[0]).toMatchObject({ umbral: -30, titulo: 'Tu negocio pasó a modo consulta' });
      expect(avisosPublicados()[0].mensaje).toMatch(/^Tu plan venció el domingo 16 de agosto y no se renovó: desde el martes 15 de septiembre puedes mirar/);
      expect(correo.enviados).toHaveLength(1);
      expect(tenant.ultimoUmbralAvisado).toBe(-30);
    });

    it('de punta a punta: el día que vence, el 15 y el 30, y nada más', async () => {
      const tenant = pagado(enDias(0.1), EstadoTenant.ACTIVO, null);
      await tenants.guardar(tenant);
      await avisar();
      for (let dia = 1; dia <= 29; dia++) await avisar(undefined, enDias(dia));
      // El barrido lo pasa a modo consulta el día 30, antes de avisar.
      tenant.vencerSiCorresponde(enDias(30.2), 30);
      for (let dia = 30; dia <= 40; dia++) await avisar(undefined, enDias(dia));

      expect(avisosPublicados().map((a) => a.umbral)).toEqual([0, -15, -30]);
      expect(correo.enviados).toHaveLength(3);
    });

    it('al que quedó en modo consulta hace meses no se le avisa ahora', async () => {
      await tenants.guardar(pagado(enDias(-90), EstadoTenant.SOLO_LECTURA, 0));
      expect((await avisar()).avisados).toBe(0);
    });

    it('la prueba vencida sigue sin estos avisos: tiene el suyo', async () => {
      await tenants.guardar(negocio({ estado: EstadoTenant.SOLO_LECTURA, trialHasta: enDias(-30), pagadoHasta: null }));
      expect((await avisar()).avisados).toBe(0);
    });
  });

  it('con una suscripción activa no se avisa lo pagado: el cargo lo hace la pasarela', async () => {
    await tenants.guardar(negocio({ estado: EstadoTenant.ACTIVO, trialHasta: null, pagadoHasta: enDias(3) }));
    const conSuscripcion: CobroDelPlanPort = {
      consultar: () =>
        Promise.resolve({ pasarela: 'flow', suscripcion: { estado: 'activa', periodicidad: 'mensual', tarjeta: null, proximoCobro: null, mesGratisHasta: null } }),
    };

    expect((await avisar(conSuscripcion)).avisados).toBe(0);
  });

  it('en el mes gratis del plan anual no se avisa "tu prueba termina": ese día es el primer cobro, y lo hace la pasarela', async () => {
    await tenants.guardar(negocio({ estado: EstadoTenant.TRIAL, trialHasta: enDias(3) }));
    const anualConTarjeta: CobroDelPlanPort = {
      consultar: () =>
        Promise.resolve({
          pasarela: 'flow',
          suscripcion: {
            estado: 'activa',
            periodicidad: 'anual',
            tarjeta: { marca: 'Visa', ultimos4: '4242' },
            proximoCobro: enDias(3).toISOString(),
            mesGratisHasta: enDias(3).toISOString(),
          },
        }),
    };

    expect((await avisar(anualConTarjeta)).avisados).toBe(0);
  });

  it('si el correo falla, el aviso en la app sale igual y el umbral no se repite', async () => {
    const tenant = negocio({ estado: EstadoTenant.TRIAL, trialHasta: enDias(1) });
    await tenants.guardar(tenant);
    correo.falla = true;

    expect((await avisar()).avisados).toBe(1);
    expect(avisosPublicados()).toHaveLength(1);
    expect((await avisar()).avisados).toBe(0);
  });

  it('sin correo del dueño avisa solo en la app', async () => {
    await tenants.guardar(negocio({ estado: EstadoTenant.TRIAL, trialHasta: enDias(7) }));
    avisos.correo = null;

    expect((await avisar()).avisados).toBe(1);
    expect(correo.enviados).toHaveLength(0);
  });

  it('el nombre del negocio va escapado en el correo', async () => {
    await tenants.guardar(negocio({ estado: EstadoTenant.TRIAL, trialHasta: enDias(3) }));

    await avisar();

    expect(correo.enviados[0].html).toContain('Almacén &lt;Rosa&gt;');
    expect(correo.enviados[0].html).not.toContain('<Rosa>');
  });
});

describe('Tenant · umbral de aviso de vencimiento', () => {
  it.each([
    [8, null],
    [7, 7],
    [5, 7],
    [3, 3],
    [2, 3],
    [1, 1],
    [0, 0],
    [-2, 0],
  ])('a %i días toca el umbral %p', (dias, umbral) => {
    const tenant = negocio({ estado: EstadoTenant.TRIAL, trialHasta: enDias(dias) });
    expect(tenant.umbralDeAvisoPendiente(HOY)).toBe(umbral);
  });

  it('lo pagado suma el día que pasa a solo vender cuando se le dicen los días (#159)', () => {
    const despues = { pausa: 15, consulta: 30 };
    const pagado = (dias: number) => negocio({ estado: EstadoTenant.ACTIVO, trialHasta: null, pagadoHasta: enDias(dias) });
    expect(pagado(-14).umbralDeAvisoPendiente(HOY, despues)).toBe(0);
    expect(pagado(-15).umbralDeAvisoPendiente(HOY, despues)).toBe(-15);
    expect(pagado(-20).umbralDeAvisoPendiente(HOY, despues)).toBe(-15);
    // Sin los días, como antes.
    expect(pagado(-15).umbralDeAvisoPendiente(HOY)).toBe(0);
  });

  it('en modo consulta o suspendido no hay aviso que mandar', () => {
    expect(negocio({ estado: EstadoTenant.SOLO_LECTURA, trialHasta: enDias(0) }).umbralDeAvisoPendiente(HOY)).toBeNull();
    expect(negocio({ estado: EstadoTenant.SUSPENDIDO, trialHasta: enDias(1) }).umbralDeAvisoPendiente(HOY)).toBeNull();
  });
});
