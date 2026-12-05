import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { Tenant } from '@modules/tenancy/domain/entities/tenant.entity';
import { Adicionales } from '@modules/tenancy/domain/value-objects/adicionales';
import { EstadoTenant } from '@modules/tenancy/domain/value-objects/estado-tenant.vo';
import { Plan } from '@modules/tenancy/domain/value-objects/plan.vo';
import { Rubro } from '@modules/tenancy/domain/value-objects/rubro.vo';
import { Subdominio } from '@modules/tenancy/domain/value-objects/subdominio.vo';
import { InMemoryTenantRepository } from '@modules/tenancy/infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { TenancyPlanDelNegocioAdapter } from './tenancy-plan-del-negocio.adapter';

describe('TenancyPlanDelNegocioAdapter', () => {
  const id = UniqueEntityId.crear();

  async function topeDe(plan: Plan, adicionales?: Adicionales, baja: { adicionalesProximos?: Adicionales; adicionalesBajanEl?: Date } = {}) {
    const tenants = new InMemoryTenantRepository();
    return TenantContext.run(id.toString(), async () => {
      await tenants.guardar(
        Tenant.desdePersistencia(
          {
            nombre: 'Almacén',
            subdominio: Subdominio.crear('almacen-tope'),
            rut: null,
            rubro: Rubro.ALMACEN,
            plan,
            adicionales,
            ...baja,
            estado: EstadoTenant.ACTIVO,
            trialHasta: null,
            dominios: [],
          },
          id,
        ),
      );
      return new TenancyPlanDelNegocioAdapter(tenants).topeDeUsuarios();
    });
  }

  it('el plan trae 2 personas', async () => {
    expect(await topeDe(Plan.INICIO)).toMatchObject({ tope: 2, plan: 'HiGestio' });
  });

  it('cada sucursal adicional suma 2, cada persona 1 y cada pack 3', async () => {
    expect((await topeDe(Plan.INICIO, { sucursales: 1, usuarios: 3, packs: 2 })).tope).toBe(2 + 2 + 3 + 6);
  });

  it('cuando la baja programada ya llegó, cuenta lo que quedó', async () => {
    const resultado = await topeDe(
      Plan.INICIO,
      { sucursales: 0, usuarios: 5, packs: 0 },
      { adicionalesProximos: { sucursales: 0, usuarios: 1, packs: 0 }, adicionalesBajanEl: new Date(Date.now() - 1000) },
    );
    expect(resultado.tope).toBe(3);
  });

  it('el negocio que estaba en Pro sigue sin tope', async () => {
    expect((await topeDe(Plan.PRO)).tope).toBe(Infinity);
  });
});
