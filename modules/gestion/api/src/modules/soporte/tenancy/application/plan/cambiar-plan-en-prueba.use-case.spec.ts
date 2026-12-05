import { EstadoTenant } from '../../domain/value-objects/estado-tenant.vo';
import { Plan } from '../../domain/value-objects/plan.vo';
import { InMemoryConfiguracionTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-configuracion-tenant.repository';
import { InMemorySucursalRepository } from '../../infrastructure/persistence/in-memory/in-memory-sucursal.repository';
import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { RegistrarTenantUseCase } from '../tenant/registrar-tenant.use-case';
import { PlanNoSeOfreceException, SoloEnPruebaException } from '../../tenancy.exceptions';
import { CambiarPlanEnPruebaUseCase } from './cambiar-plan-en-prueba.use-case';

/**
 * CAMBIAR DE PLAN MIENTRAS SE PRUEBA.
 *
 * Desde el 08-11-2026 hay un solo plan con todo, así que esto solo le sirve al
 * que quedó en Pro y a un front de antes que todavía mande otro código.
 *
 * Lo que estos tests fijan son las dos mitades: que durante la prueba se pueda
 * solo, y que ya contratado NO se pueda, porque ahí cambiar de plan cambia lo
 * que el cliente paga.
 */
describe('CambiarPlanEnPruebaUseCase', () => {
  let tenants: InMemoryTenantRepository;
  let configuraciones: InMemoryConfiguracionTenantRepository;
  let cambiar: CambiarPlanEnPruebaUseCase;

  const publisher = { publish: jest.fn().mockResolvedValue(undefined) };

  /** Da de alta un negocio de verdad: nace en prueba, con su configuración. */
  async function darDeAlta(plan?: string): Promise<string> {
    tenants = new InMemoryTenantRepository();
    configuraciones = new InMemoryConfiguracionTenantRepository();
    cambiar = new CambiarPlanEnPruebaUseCase(tenants, configuraciones);
    const { id } = await new RegistrarTenantUseCase(
      tenants,
      configuraciones,
      new InMemorySucursalRepository(),
      publisher,
    ).execute({ nombre: 'Los Aromos', subdominio: 'losaromos', rubro: 'almacen', plan });
    return id;
  }

  const modulosDe = async (id: string) =>
    (await configuraciones.buscarPorTenantId(UniqueEntityId.desde(id)))?.modulosActivos ?? [];

  it('durante la prueba se cambia de plan sin pedirle permiso a nadie', async () => {
    const id = await darDeAlta();

    await expect(cambiar.execute({ tenantId: id, plan: 'inicio' })).resolves.toEqual({ plan: 'inicio' });
  });

  it('SALIR DE PRO NO APAGA NADA: el plan único trae todo', async () => {
    const id = await darDeAlta('pro');
    const enPro = await modulosDe(id);

    await cambiar.execute({ tenantId: id, plan: 'inicio' });

    expect(await modulosDe(id)).toEqual(expect.arrayContaining(enPro));
  });

  it('Pyme, que todavía llega de un front de antes, se entiende como el plan único', async () => {
    const id = await darDeAlta();

    await expect(cambiar.execute({ tenantId: id, plan: 'pyme' })).resolves.toEqual({ plan: 'inicio' });
  });

  it('NO SACA DE LA PRUEBA: los días que quedaban siguen ahí', async () => {
    // `activarPlan` existe para contratar de verdad y termina el trial. Esto es
    // otra cosa, y confundirlas pondría a pagar a alguien que solo estaba
    // mirando.
    const id = await darDeAlta();
    const antes = await tenants.buscarPorId(UniqueEntityId.desde(id));
    const vencimiento = antes?.trialHasta?.getTime();

    await cambiar.execute({ tenantId: id, plan: 'inicio' });

    const despues = await tenants.buscarPorId(UniqueEntityId.desde(id));
    expect(despues?.estado).toBe(antes?.estado);
    expect(despues?.trialHasta?.getTime()).toBe(vencimiento);
  });

  it('YA CONTRATADO NO SE CAMBIA SOLO', async () => {
    // Cambiar de plan cambia lo que paga: ni subirle el cobro sin avisar, ni
    // bajárselo dejándolo con módulos apagados de un día para otro.
    const id = await darDeAlta();
    const tenant = await tenants.buscarPorId(UniqueEntityId.desde(id));
    tenant!.activarPlan(Plan.INICIO);
    await tenants.guardar(tenant!);

    await expect(cambiar.execute({ tenantId: id, plan: 'inicio' })).rejects.toThrow(
      SoloEnPruebaException,
    );
  });

  it('LO RECONOCE AUNQUE EL NEGOCIO VENGA DE LA BASE, no solo de memoria', async () => {
    // La primera versión comparaba el estado por referencia
    // (`estado === EstadoTenant.TRIAL`). Un tenant recién leído de la base trae
    // un estado NUEVO, así que esa comparación daba falso siempre y ningún
    // cliente de verdad podía cambiar de plan. En memoria pasaba, porque es el
    // mismo objeto: el test unitario en verde y producción rota.
    const id = await darDeAlta();
    const rehidratado = await tenants.buscarPorId(UniqueEntityId.desde(id));

    expect(rehidratado?.estaEnPrueba()).toBe(true);
    expect(EstadoTenant.desdeCodigo('trial').equals(EstadoTenant.TRIAL)).toBe(true);
  });

  it('un plan que no existe se rechaza y no toca nada', async () => {
    const id = await darDeAlta();

    await expect(cambiar.execute({ tenantId: id, plan: 'infinito' })).rejects.toThrow();
    const tenant = await tenants.buscarPorId(UniqueEntityId.desde(id));
    expect(tenant?.plan.codigo).toBe('inicio');
  });

  it('PRO YA NO SE OFRECE: no se prueba, y el negocio queda como estaba', async () => {
    // Desde el 08-11-2026 se vende un solo plan. Pro sigue existiendo para
    // el que ya estaba ahí, pero nadie lo elige de nuevo.
    const id = await darDeAlta('inicio');
    const antes = await modulosDe(id);

    await expect(cambiar.execute({ tenantId: id, plan: 'pro' })).rejects.toThrow(PlanNoSeOfreceException);

    const tenant = await tenants.buscarPorId(UniqueEntityId.desde(id));
    expect(tenant?.plan.codigo).toBe('inicio');
    expect(await modulosDe(id)).toEqual(antes);
  });

  it('el que ya está en Pro se puede pasar al plan único, pero no volver a Pro', async () => {
    const id = await darDeAlta('pro');

    await expect(cambiar.execute({ tenantId: id, plan: 'inicio' })).resolves.toEqual({ plan: 'inicio' });
    await expect(cambiar.execute({ tenantId: id, plan: 'pro' })).rejects.toThrow(PlanNoSeOfreceException);
  });
});
