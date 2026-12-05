import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Tenant } from '../../domain/entities/tenant.entity';
import { Dominio } from '../../domain/entities/dominio.entity';
import { EstadoTenant } from '../../domain/value-objects/estado-tenant.vo';
import { Plan } from '../../domain/value-objects/plan.vo';
import { Rubro } from '../../domain/value-objects/rubro.vo';
import { Subdominio } from '../../domain/value-objects/subdominio.vo';
import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { SinPasarelaAdapter } from '../../infrastructure/adapters/sin-pasarela.adapter';
import { CobroDelPlanPort } from '../ports/cobro-del-plan.port';
import { TenantNoEncontradoException } from '../../tenancy.exceptions';
import { ConsultarMiPlanUseCase } from './consultar-mi-plan.use-case';

const AHORA = new Date('2026-09-15T15:00:00.000Z');
const MS_POR_DIA = 24 * 60 * 60 * 1000;

function negocio(props: { estado: EstadoTenant; trialHasta: Date | null; pagadoHasta?: Date | null }): Tenant {
  return Tenant.desdePersistencia(
    {
      nombre: 'Botillería Don Claudio',
      subdominio: Subdominio.crear('donclaudio'),
      rut: null,
      rubro: Rubro.BOTILLERIA,
      plan: Plan.INICIO,
      dominios: [Dominio.crear('donclaudio.higestio.com', true)],
      ...props,
    },
    UniqueEntityId.crear(),
  );
}

describe('ConsultarMiPlan', () => {
  let tenants: InMemoryTenantRepository;

  beforeEach(() => {
    tenants = new InMemoryTenantRepository();
  });

  const consultar = (tenant: Tenant, cobro: CobroDelPlanPort = new SinPasarelaAdapter()) =>
    new ConsultarMiPlanUseCase(tenants, cobro, () => 3).execute(tenant.id.toString(), AHORA);

  it('DON CLAUDIO: activo, sin pagado hasta, con la prueba vieja, vende y no ve aviso (NF-1)', async () => {
    const donClaudio = negocio({
      estado: EstadoTenant.ACTIVO,
      trialHasta: new Date('2026-07-20T00:00:00Z'),
      pagadoHasta: null,
    });
    await tenants.guardar(donClaudio);

    expect(await consultar(donClaudio)).toEqual({
      plan: 'inicio',
      estado: 'activo',
      pruebaHasta: null,
      pagadoHasta: null,
      graciaHasta: null,
      pausaDesde: null,
      diasRestantes: null,
      puedeOperar: true,
      soloVender: false,
      aviso: null,
      precios: { inicio: 39990 },
      preciosAnuales: { inicio: 399900 },
      // Activo: el mes gratis del anual no le toca.
      mesGratisDelAnualHasta: null,
      pasarela: 'apagada',
      suscripcion: null,
    });
  });

  it('en prueba por vencer: las fechas en ISO y la gracia calculada', async () => {
    const trialHasta = new Date(AHORA.getTime() + 3 * MS_POR_DIA);
    const tenant = negocio({ estado: EstadoTenant.TRIAL, trialHasta });
    await tenants.guardar(tenant);

    const plan = await consultar(tenant);

    expect(plan).toMatchObject({
      estado: 'trial',
      pruebaHasta: trialHasta.toISOString(),
      graciaHasta: new Date(trialHasta.getTime() + 3 * MS_POR_DIA).toISOString(),
      diasRestantes: 3,
      puedeOperar: true,
      aviso: 'por_vencer',
    });
  });

  it('lo que diga la pasarela llega tal cual', async () => {
    const tenant = negocio({
      estado: EstadoTenant.ACTIVO,
      trialHasta: null,
      pagadoHasta: new Date(AHORA.getTime() + 20 * MS_POR_DIA),
    });
    await tenants.guardar(tenant);
    const conTarjeta: CobroDelPlanPort = {
      consultar: () =>
        Promise.resolve({
          pasarela: 'flow',
          suscripcion: {
            estado: 'con_problemas',
            periodicidad: 'mensual',
            tarjeta: { marca: 'Visa', ultimos4: '4242' },
            proximoCobro: null,
            mesGratisHasta: null,
          },
        }),
    };

    const plan = await consultar(tenant, conTarjeta);

    expect(plan.pasarela).toBe('flow');
    expect(plan.suscripcion?.tarjeta).toEqual({ marca: 'Visa', ultimos4: '4242' });
    expect(plan.aviso).toBe('cobro_fallido');
  });

  it('UN NEGOCIO QUE QUEDÓ EN PRO no se rompe: ve su plan, puede operar, y los precios son de lo que se vende', async () => {
    // Pro se retiró el 15-09-2026, pero el que ya estaba ahí sigue igual.
    const enPro = Tenant.desdePersistencia(
      {
        nombre: 'Negocio en Pro',
        subdominio: Subdominio.crear('negocio-en-pro'),
        rut: null,
        rubro: Rubro.BOTILLERIA,
        plan: Plan.PRO,
        estado: EstadoTenant.ACTIVO,
        trialHasta: null,
        pagadoHasta: null,
        dominios: [Dominio.crear('negocio-en-pro.higestio.com', true)],
      },
      UniqueEntityId.crear(),
    );
    await tenants.guardar(enPro);

    expect(await consultar(enPro)).toMatchObject({
      plan: 'pro',
      estado: 'activo',
      puedeOperar: true,
      aviso: null,
      precios: { inicio: 39990 },
    });
  });

  it('un negocio que no existe es 404', async () => {
    const fantasma = negocio({ estado: EstadoTenant.TRIAL, trialHasta: null });

    await expect(consultar(fantasma)).rejects.toThrow(TenantNoEncontradoException);
  });
  describe('el mes gratis del plan anual', () => {
    const suscripcion = (props: Partial<{ estado: 'pendiente' | 'activa' | 'cancelada' | 'con_problemas'; mesGratisHasta: string | null }>) => ({
      consultar: () =>
        Promise.resolve({
          pasarela: 'flow' as const,
          suscripcion: {
            estado: props.estado ?? 'pendiente',
            periodicidad: 'anual' as const,
            tarjeta: null,
            proximoCobro: null,
            mesGratisHasta: props.mesGratisHasta ?? null,
          },
        }),
    });

    it('en prueba: el primer cobro sería 30 días después de que termine la prueba', async () => {
      const trialHasta = new Date(AHORA.getTime() + 10 * MS_POR_DIA);
      const tenant = negocio({ estado: EstadoTenant.TRIAL, trialHasta });
      await tenants.guardar(tenant);

      const plan = await consultar(tenant);

      expect(plan.mesGratisDelAnualHasta).toBe(new Date(trialHasta.getTime() + 30 * MS_POR_DIA).toISOString());
    });

    it('con la prueba vencida sin pagar: 30 días desde hoy', async () => {
      const tenant = negocio({ estado: EstadoTenant.SOLO_LECTURA, trialHasta: new Date(AHORA.getTime() - 5 * MS_POR_DIA) });
      await tenants.guardar(tenant);

      expect((await consultar(tenant)).mesGratisDelAnualHasta).toBe(new Date(AHORA.getTime() + 30 * MS_POR_DIA).toISOString());
    });

    it('al que ya pagó alguna vez no le toca, aunque esté en modo consulta', async () => {
      const tenant = negocio({
        estado: EstadoTenant.SOLO_LECTURA,
        trialHasta: null,
        pagadoHasta: new Date(AHORA.getTime() - 5 * MS_POR_DIA),
      });
      await tenants.guardar(tenant);

      expect((await consultar(tenant)).mesGratisDelAnualHasta).toBeNull();
    });

    it('una sola vez: si ya lo usó, no se ofrece de nuevo', async () => {
      const tenant = negocio({ estado: EstadoTenant.TRIAL, trialHasta: new Date(AHORA.getTime() + 10 * MS_POR_DIA) });
      await tenants.guardar(tenant);

      const plan = await consultar(tenant, suscripcion({ estado: 'cancelada', mesGratisHasta: '2026-10-20T15:00:00.000Z' }));

      expect(plan.mesGratisDelAnualHasta).toBeNull();
    });

    it('con la suscripción ya cobrando no hay nada que ofrecer', async () => {
      const tenant = negocio({ estado: EstadoTenant.TRIAL, trialHasta: new Date(AHORA.getTime() + 10 * MS_POR_DIA) });
      await tenants.guardar(tenant);

      expect((await consultar(tenant, suscripcion({ estado: 'activa' }))).mesGratisDelAnualHasta).toBeNull();
    });
  });
});
