import { Tenant } from '../../domain/entities/tenant.entity';
import { Rubro } from '../../domain/value-objects/rubro.vo';
import { Subdominio } from '../../domain/value-objects/subdominio.vo';
import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { InMemoryConfiguracionTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-configuracion-tenant.repository';
import { InMemoryPagoDelPlanRepository } from '../../infrastructure/persistence/in-memory/in-memory-pago-del-plan.repository';
import { RegistrarPagoDelPlanUseCase } from './registrar-pago-del-plan.use-case';
import { ConsultarMisPagosDelPlanUseCase } from './consultar-mis-pagos-del-plan.use-case';

const AHORA = new Date('2026-09-15T15:00:00.000Z');
const UN_MES_DESPUES = new Date('2026-10-15T15:00:00.000Z');
const DOS_MESES_DESPUES = new Date('2026-11-15T15:00:00.000Z');

/** Los repos en memoria se reparten por negocio del contexto: acá todo corre en el mismo. */
const scopeSinCambiarContexto = {
  ejecutarEn: <T,>(_tenantId: string, trabajo: () => Promise<T>) => trabajo(),
};

describe('ConsultarMisPagosDelPlan', () => {
  let tenants: InMemoryTenantRepository;
  let pagos: InMemoryPagoDelPlanRepository;
  let registrar: RegistrarPagoDelPlanUseCase;
  let consultar: ConsultarMisPagosDelPlanUseCase;

  beforeEach(() => {
    tenants = new InMemoryTenantRepository();
    const configuraciones = new InMemoryConfiguracionTenantRepository();
    pagos = new InMemoryPagoDelPlanRepository(tenants);
    registrar = new RegistrarPagoDelPlanUseCase(pagos, configuraciones, scopeSinCambiarContexto);
    consultar = new ConsultarMisPagosDelPlanUseCase(pagos);
  });

  async function unNegocio(nombre: string): Promise<Tenant> {
    const tenant = Tenant.crear(
      {
        nombre,
        subdominio: Subdominio.crear(`almacen-${Math.random().toString(36).slice(2, 8)}`),
        rubro: Rubro.ALMACEN,
        hostnamePrincipal: 'almacen.higestio.com',
      },
      AHORA,
    );
    await tenants.guardar(tenant);
    return tenant;
  }

  it('el negocio ve cada cobro con su fecha, su monto, su plan y con qué se pagó', async () => {
    const negocio = await unNegocio('Los Aromos');
    await registrar.execute({
      tenantId: negocio.id.toString(),
      proveedor: 'flow',
      referenciaExterna: 'importe-1001',
      plan: 'inicio',
      monto: 39_990,
      periodo: { desde: AHORA, hasta: UN_MES_DESPUES },
      registradoPor: null,
      nota: 'Cobro mensual con tarjeta',
    });

    const { pagos: vistos } = await consultar.execute(negocio.id.toString());

    expect(vistos).toEqual([
      {
        fecha: expect.any(String) as string,
        monto: 39_990,
        concepto: 'Plan',
        plan: 'inicio',
        medio: 'flow',
        periodoDesde: AHORA.toISOString(),
        periodoHasta: UN_MES_DESPUES.toISOString(),
      },
    ]);
  });

  it('los ordena del más nuevo al más viejo: el último cobro se lee primero', async () => {
    const negocio = await unNegocio('Los Aromos');
    for (const [referencia, desde, hasta] of [
      ['importe-1001', AHORA, UN_MES_DESPUES],
      ['importe-1002', UN_MES_DESPUES, DOS_MESES_DESPUES],
    ] as const) {
      await registrar.execute({
        tenantId: negocio.id.toString(),
        proveedor: 'flow',
        referenciaExterna: referencia,
        plan: 'inicio',
        monto: 39_990,
        periodo: { desde, hasta },
        registradoPor: null,
        nota: null,
        ahora: desde,
      });
    }

    const { pagos: vistos } = await consultar.execute(negocio.id.toString());

    expect(vistos.map((p) => p.periodoDesde)).toEqual([UN_MES_DESPUES.toISOString(), AHORA.toISOString()]);
  });

  it('NO MUESTRA LOS COBROS DE OTRO NEGOCIO, y el que nunca pagó ve la lista vacía', async () => {
    const mio = await unNegocio('Los Aromos');
    const ajeno = await unNegocio('El Sol');
    await registrar.execute({
      tenantId: ajeno.id.toString(),
      proveedor: 'transferencia',
      referenciaExterna: 'transferencia-7',
      plan: 'inicio',
      monto: 39_990,
      periodo: { meses: 1 },
      registradoPor: 'alguien-de-la-plataforma',
      nota: null,
    });

    expect((await consultar.execute(mio.id.toString())).pagos).toEqual([]);
    expect((await consultar.execute(ajeno.id.toString())).pagos).toMatchObject([
      { monto: 39_990, plan: 'inicio', medio: 'transferencia' },
    ]);
  });
});
