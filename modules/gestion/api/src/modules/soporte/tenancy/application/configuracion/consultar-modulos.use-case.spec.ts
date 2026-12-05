import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryConfiguracionTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-configuracion-tenant.repository';
import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { ConfiguracionTenant } from '../../domain/entities/configuracion-tenant.entity';
import { Tenant } from '../../domain/entities/tenant.entity';
import { Rubro } from '../../domain/value-objects/rubro.vo';
import { Subdominio } from '../../domain/value-objects/subdominio.vo';
import { Plan } from '../../domain/value-objects/plan.vo';
import { ConsultarModulosUseCase } from './consultar-modulos.use-case';

/**
 * LA PANTALLA DE MÓDULOS, POR LOS SIETE GRUPOS DEL DÍA (24-10-2026).
 *
 * Antes se agrupaba por rubro y el mismo módulo salía dos o tres veces. Ahora
 * cada módulo sale una vez, en su grupo, y los grupos en el orden del día.
 */
describe('ConsultarModulosUseCase · los siete grupos', () => {
  let configuraciones: InMemoryConfiguracionTenantRepository;
  let tenants: InMemoryTenantRepository;

  /** Un negocio en el plan único con su configuración. */
  async function negocioCon(modulosEncendidos: string[] | null = null, plan: Plan = Plan.INICIO): Promise<string> {
    const tenant = Tenant.crear(
      {
        nombre: 'El Trago',
        subdominio: Subdominio.crear(`trago${Math.random().toString(36).slice(2, 8)}`),
        rubro: Rubro.BOTILLERIA,
        hostnamePrincipal: 'trago.higestio.com',
        plan,
      },
      new Date('2026-09-16'),
    );
    await tenants.guardar(tenant);
    const configuracion = ConfiguracionTenant.crear(
      UniqueEntityId.desde(tenant.id.toString()),
      Rubro.BOTILLERIA,
      plan.codigo,
    );
    if (modulosEncendidos !== null) {
      configuracion.definirModulosActivos(modulosEncendidos);
    }
    await configuraciones.guardar(configuracion);
    return tenant.id.toString();
  }

  /** Todas las claves que la pantalla llega a mostrar, de todas las categorías. */
  function clavesOfrecidas(categorias: { modulos: { clave: string }[] }[]): string[] {
    return categorias.flatMap((categoria) => categoria.modulos.map((modulo) => modulo.clave));
  }

  beforeEach(() => {
    configuraciones = new InMemoryConfiguracionTenantRepository();
    tenants = new InMemoryTenantRepository();
  });

  it('vienen los siete grupos, en el orden del día, y cada módulo una sola vez', async () => {
    const tenantId = await negocioCon();

    const grupos = await new ConsultarModulosUseCase(configuraciones, tenants).execute(tenantId);

    expect(grupos.map((g) => g.nombre)).toEqual([
      'Vender',
      'Cobrar y clientes',
      'SII y papeles',
      'Comprar y gastos',
      'Stock y producción',
      'Reparto',
      'Mirar el negocio',
    ]);
    const claves = clavesOfrecidas(grupos);
    expect(new Set(claves).size).toBe(claves.length);
    expect(grupos.find((g) => g.categoria === 'sii')?.modulos.map((m) => m.clave)).toEqual([
      'fiscal',
      'notas_credito',
      'remitos',
      'libro_iva',
    ]);
  });

  it('ya no ofrece lo que salió del catálogo', async () => {
    const tenantId = await negocioCon();

    const claves = clavesOfrecidas(await new ConsultarModulosUseCase(configuraciones, tenants).execute(tenantId));

    for (const clave of ['restriccion_alcohol', 'caja_completa', 'merma', 'precio_dia', 'fraccionamiento', 'venta_por_pack', 'notas_debito', 'rutas', 'dashboard_avanzado']) {
      expect(claves).not.toContain(clave);
    }
    // Y los Envases sí se ofrecen: ya tienen dónde cargarse.
    expect(claves).toContain('envases_retornables');
  });

  it('la bitácora sale encendida, sin interruptor y disponible en el plan único', async () => {
    const tenantId = await negocioCon();

    const bitacora = (await new ConsultarModulosUseCase(configuraciones, tenants).execute(tenantId))
      .flatMap((g) => g.modulos)
      .find((m) => m.clave === 'auditoria');

    expect(bitacora).toMatchObject({ activo: true, apagable: false, disponible: true });
  });
});
