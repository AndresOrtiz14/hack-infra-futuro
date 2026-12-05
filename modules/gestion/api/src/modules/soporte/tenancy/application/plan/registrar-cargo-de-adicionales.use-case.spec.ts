import { Plan } from '../../domain/value-objects/plan.vo';
import { Tenant } from '../../domain/entities/tenant.entity';
import { Rubro } from '../../domain/value-objects/rubro.vo';
import { Subdominio } from '../../domain/value-objects/subdominio.vo';
import { InMemoryPagoDelPlanRepository } from '../../infrastructure/persistence/in-memory/in-memory-pago-del-plan.repository';
import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { ConsultarMisPagosDelPlanUseCase } from './consultar-mis-pagos-del-plan.use-case';
import { RegistrarCargoDeAdicionalesUseCase } from './registrar-cargo-de-adicionales.use-case';

const AHORA = new Date('2026-11-11T15:00:00.000Z');
const FIN_DEL_MES = new Date('2026-12-01T03:00:00.000Z');

describe('un cargo de adicionales', () => {
  let tenants: InMemoryTenantRepository;
  let pagos: InMemoryPagoDelPlanRepository;
  let registrar: RegistrarCargoDeAdicionalesUseCase;
  let tenant: Tenant;

  const cargo = (referencia = 'adp-1') => ({
    tenantId: tenant.id.toString(),
    proveedor: 'flow' as const,
    referenciaExterna: referencia,
    plan: 'inicio',
    monto: 13_327,
    periodoDesde: AHORA,
    periodoHasta: FIN_DEL_MES,
    nota: 'Adicionales, lo que quedaba del mes',
    pagadoEl: AHORA,
  });

  beforeEach(async () => {
    tenants = new InMemoryTenantRepository();
    pagos = new InMemoryPagoDelPlanRepository(tenants);
    registrar = new RegistrarCargoDeAdicionalesUseCase(pagos);
    tenant = Tenant.crear(
      {
        nombre: 'Los Aromos',
        subdominio: Subdominio.crear('aromos'),
        rubro: Rubro.ALMACEN,
        hostnamePrincipal: 'aromos.higestio.com',
      },
      AHORA,
    );
    await tenants.guardar(tenant);
  });

  it('un negocio en prueba sigue en prueba: no se activa, ni gana pagado hasta, ni cambia de plan', async () => {
    await expect(registrar.execute(cargo())).resolves.toBe('registrado');

    const despues = await tenants.buscarPorId(tenant.id);
    expect(despues?.estado.esTrial()).toBe(true);
    expect(despues?.pagadoHasta ?? null).toBeNull();
    expect(despues?.plan.codigo).toBe(tenant.plan.codigo);
  });

  it('a un negocio activo no le corre el pagado hasta, aunque el cargo llegue más lejos', async () => {
    const pagadoHasta = new Date('2026-11-20T03:00:00.000Z');
    tenant.registrarPago(Plan.INICIO, pagadoHasta);
    await tenants.guardar(tenant);

    await registrar.execute(cargo());

    const despues = await tenants.buscarPorId(tenant.id);
    expect(despues?.pagadoHasta).toEqual(pagadoHasta);
    expect(despues?.estado.esActivo()).toBe(true);
  });

  it('no escribe la fila del negocio', async () => {
    const guardar = jest.spyOn(tenants, 'guardar');
    await registrar.execute(cargo());
    expect(guardar).not.toHaveBeenCalled();
  });

  it('la misma referencia no se anota dos veces', async () => {
    await registrar.execute(cargo());
    await expect(registrar.execute(cargo())).resolves.toBe('ya_estaba');
    expect(await pagos.listarDelNegocio(tenant.id)).toHaveLength(1);
  });

  it('sale en Mis pagos con su concepto', async () => {
    await registrar.execute(cargo());

    const { pagos: lista } = await new ConsultarMisPagosDelPlanUseCase(pagos).execute(tenant.id.toString());

    expect(lista).toEqual([
      expect.objectContaining({ concepto: 'Adicionales', monto: 13_327, medio: 'flow', fecha: AHORA.toISOString() }),
    ]);
  });
});
