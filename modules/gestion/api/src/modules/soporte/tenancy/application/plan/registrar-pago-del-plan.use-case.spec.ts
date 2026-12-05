import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Tenant } from '../../domain/entities/tenant.entity';
import { EstadoTenant } from '../../domain/value-objects/estado-tenant.vo';
import { Rubro } from '../../domain/value-objects/rubro.vo';
import { Subdominio } from '../../domain/value-objects/subdominio.vo';
import { ConfiguracionTenant } from '../../domain/entities/configuracion-tenant.entity';
import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { InMemoryConfiguracionTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-configuracion-tenant.repository';
import { InMemoryPagoDelPlanRepository } from '../../infrastructure/persistence/in-memory/in-memory-pago-del-plan.repository';
import {
  PagoDelPlanInvalidoException,
  PlanNoSeOfreceException,
  TenantNoEncontradoException,
} from '../../tenancy.exceptions';
import { RegistrarPagoDelPlanInput, RegistrarPagoDelPlanUseCase } from './registrar-pago-del-plan.use-case';

const AHORA = new Date('2026-09-15T15:00:00.000Z');
const MS_POR_DIA = 24 * 60 * 60 * 1000;

/** Los repos en memoria se reparten por negocio del contexto: acá todo corre en el mismo. */
const scopeSinCambiarContexto = {
  ejecutarEn: <T,>(_tenantId: string, trabajo: () => Promise<T>) => trabajo(),
};

describe('RegistrarPagoDelPlan', () => {
  let tenants: InMemoryTenantRepository;
  let configuraciones: InMemoryConfiguracionTenantRepository;
  let pagos: InMemoryPagoDelPlanRepository;
  let registrar: RegistrarPagoDelPlanUseCase;

  beforeEach(() => {
    tenants = new InMemoryTenantRepository();
    configuraciones = new InMemoryConfiguracionTenantRepository();
    pagos = new InMemoryPagoDelPlanRepository(tenants);
    registrar = new RegistrarPagoDelPlanUseCase(pagos, configuraciones, scopeSinCambiarContexto);
  });

  async function negocioEnPrueba(creadoHaceDias = 2): Promise<Tenant> {
    const tenant = Tenant.crear(
      {
        nombre: 'Almacén Rosa',
        subdominio: Subdominio.crear(`almacen-${Math.random().toString(36).slice(2, 8)}`),
        rubro: Rubro.ALMACEN,
        hostnamePrincipal: 'almacen-rosa.higestio.com',
      },
      new Date(AHORA.getTime() - creadoHaceDias * MS_POR_DIA),
    );
    await tenants.guardar(tenant);
    await configuraciones.guardar(ConfiguracionTenant.crear(tenant.id, Rubro.ALMACEN, 'inicio'));
    return tenant;
  }

  const pagoDeFlow = (tenant: Tenant, cambios: Partial<RegistrarPagoDelPlanInput> = {}): RegistrarPagoDelPlanInput => ({
    tenantId: tenant.id.toString(),
    proveedor: 'flow',
    referenciaExterna: 'flow-order-1001',
    plan: 'inicio',
    monto: 39990,
    periodo: { desde: AHORA, hasta: new Date('2026-10-15T15:00:00.000Z') },
    registradoPor: null,
    ahora: AHORA,
    ...cambios,
  });

  it('deja al negocio activo, en el plan pagado y pagado hasta el fin del período', async () => {
    const tenant = await negocioEnPrueba();

    const salida = await registrar.execute(pagoDeFlow(tenant));

    expect(salida).toMatchObject({
      resultado: 'registrado',
      estado: 'activo',
      plan: 'inicio',
      pagadoHasta: '2026-10-15T15:00:00.000Z',
    });
    expect(tenant.trialHasta).toBeNull();
    expect(await pagos.listarDelNegocio(tenant.id)).toHaveLength(1);
  });

  it('EL MISMO PAGO AVISADO DOS VECES corre el mes una sola vez (O3-RN1)', async () => {
    const tenant = await negocioEnPrueba();
    await registrar.execute(pagoDeFlow(tenant));

    const segunda = await registrar.execute(
      pagoDeFlow(tenant, { periodo: { desde: AHORA, hasta: new Date('2026-11-15T15:00:00.000Z') } }),
    );

    expect(segunda.resultado).toBe('ya_estaba');
    expect(tenant.pagadoHasta?.toISOString()).toBe('2026-10-15T15:00:00.000Z');
    expect(await pagos.listarDelNegocio(tenant.id)).toHaveLength(1);
  });

  it('un pago tardío reactiva a un negocio en modo consulta (O3-RN4)', async () => {
    const tenant = await negocioEnPrueba(40);
    tenant.vencerTrial(AHORA);
    expect(tenant.estado.esSoloLectura()).toBe(true);

    await registrar.execute(pagoDeFlow(tenant));

    expect(tenant.estado.esActivo()).toBe(true);
  });

  it('un negocio suspendido queda pagado pero sigue suspendido: eso lo levanta la plataforma', async () => {
    const tenant = await negocioEnPrueba();
    tenant.suspender();

    const salida = await registrar.execute(pagoDeFlow(tenant));

    expect(salida.estado).toBe('suspendido');
    expect(tenant.pagadoHasta?.toISOString()).toBe('2026-10-15T15:00:00.000Z');
  });

  describe('a mano, por meses (consola de la plataforma)', () => {
    const aMano = (tenant: Tenant, referencia: string, meses: number): RegistrarPagoDelPlanInput => ({
      tenantId: tenant.id.toString(),
      proveedor: 'transferencia',
      referenciaExterna: referencia,
      plan: 'inicio',
      monto: 34000 * meses,
      periodo: { meses },
      registradoPor: '00000000-0000-4000-8000-00000000cafe',
      nota: 'Transferencia del 14-09',
      ahora: AHORA,
    });

    it('sin pagado hasta, cuenta desde hoy', async () => {
      const tenant = await negocioEnPrueba();

      const salida = await registrar.execute(aMano(tenant, 'manual-1', 2));

      expect(salida.periodoDesde).toBe(AHORA.toISOString());
      expect(salida.pagadoHasta).toBe('2026-11-15T15:00:00.000Z');
    });

    it('dos pagos seguidos suman: el segundo cuenta desde donde terminó el primero', async () => {
      const tenant = await negocioEnPrueba();

      await registrar.execute(aMano(tenant, 'manual-1', 1));
      const segunda = await registrar.execute(aMano(tenant, 'manual-2', 1));

      expect(segunda.periodoDesde).toBe('2026-10-15T15:00:00.000Z');
      expect(segunda.pagadoHasta).toBe('2026-11-15T15:00:00.000Z');
    });

    it('con lo pagado ya vencido, cuenta desde hoy y no desde la fecha vieja', async () => {
      const tenant = await negocioEnPrueba();
      tenant.registrarPago(tenant.plan, new Date('2026-08-01T00:00:00.000Z'));

      const salida = await registrar.execute(aMano(tenant, 'manual-1', 1));

      expect(salida.periodoDesde).toBe(AHORA.toISOString());
    });

    it('anota quién lo registró y la nota', async () => {
      const tenant = await negocioEnPrueba();

      await registrar.execute(aMano(tenant, 'manual-1', 1));

      const [pago] = await pagos.listarDelNegocio(tenant.id);
      expect(pago.registradoPor).toBe('00000000-0000-4000-8000-00000000cafe');
      expect(pago.nota).toBe('Transferencia del 14-09');
      expect(pago.monto.pesos).toBe(34000);
    });

    it('rechaza meses fuera de rango', async () => {
      const tenant = await negocioEnPrueba();

      await expect(registrar.execute(aMano(tenant, 'manual-1', 0))).rejects.toThrow(PagoDelPlanInvalidoException);
      await expect(registrar.execute(aMano(tenant, 'manual-1', 1.5))).rejects.toThrow(PagoDelPlanInvalidoException);
    });
  });

  it('si el plan no cambia, no le toca los módulos a nadie', async () => {
    const tenant = await negocioEnPrueba();
    const configuracion = (await configuraciones.buscarPorTenantId(tenant.id))!;
    const guardar = jest.spyOn(configuraciones, 'guardar');
    expect(configuracion).not.toBeNull();

    await registrar.execute(pagoDeFlow(tenant, { plan: 'inicio', monto: 34000 }));

    expect(guardar).not.toHaveBeenCalled();
  });

  it('un negocio que no existe es 404, no un pago huérfano', async () => {
    await expect(
      registrar.execute({
        tenantId: UniqueEntityId.crear().toString(),
        proveedor: 'flow',
        referenciaExterna: 'x',
        plan: 'inicio',
        monto: 39990,
        periodo: { meses: 1 },
        registradoPor: null,
      }),
    ).rejects.toThrow(TenantNoEncontradoException);
  });

  it('sin referencia no se registra: sin ella no hay forma de no cobrar dos veces', async () => {
    const tenant = await negocioEnPrueba();

    await expect(registrar.execute(pagoDeFlow(tenant, { referenciaExterna: '   ' }))).rejects.toThrow(
      PagoDelPlanInvalidoException,
    );
    expect(tenant.estado.equals(EstadoTenant.TRIAL)).toBe(true);
  });

  it('PRO YA NO SE COBRA: ni a mano ni por la pasarela, y no se anota nada', async () => {
    const tenant = await negocioEnPrueba();

    await expect(registrar.execute(pagoDeFlow(tenant, { plan: 'pro', monto: 154990 }))).rejects.toThrow(
      PlanNoSeOfreceException,
    );

    expect(await pagos.listarDelNegocio(tenant.id)).toHaveLength(0);
    expect(tenant.estado.esTrial()).toBe(true);
  });
});
