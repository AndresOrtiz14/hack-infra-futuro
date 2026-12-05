import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { Tenant } from '../../domain/entities/tenant.entity';
import { Subdominio } from '../../domain/value-objects/subdominio.vo';
import { Rubro } from '../../domain/value-objects/rubro.vo';
import { Adicionales } from '../../domain/value-objects/adicionales';
import { Plan } from '../../domain/value-objects/plan.vo';
import { TenantNoEncontradoException } from '../../tenancy.exceptions';
import {
  ConsultarPlanYConsumoUseCase,
  type ConsumoDelNegocioPort,
} from './consultar-plan-y-consumo.use-case';

/**
 * Lo que este caso de uso tiene que dejar dicho es simple pero fácil de
 * arruinar: cuánto se puede y cuánto se lleva usado. Un tope mal traducido a
 * JSON (el famoso `Infinity`) deja al front mostrando "0 de 0" en el plan más
 * caro.
 */
describe('ConsultarPlanYConsumo', () => {
  let tenants: InMemoryTenantRepository;

  const consumoDe = (
    usuariosActivos: number,
    localesAbiertos: number,
    documentosDelMes = 0,
    // Por omisión, todos los locales abiertos venden.
    localesQueVenden = localesAbiertos,
  ): ConsumoDelNegocioPort => ({
    consultar: async () => ({ usuariosActivos, localesAbiertos, localesQueVenden, documentosDelMes }),
  });

  async function tenantCon(plan: string, adicionales?: Adicionales): Promise<string> {
    const tenant = Tenant.crear(
      {
        nombre: 'Mi Almacén',
        subdominio: Subdominio.crear(`almacen-${plan}`),
        rubro: Rubro.BOTILLERIA,
        hostnamePrincipal: `almacen-${plan}.higestio.cl`,
        rut: null,
        plan: Plan.desdeCodigo(plan),
      },
      new Date('2026-01-01'),
    );
    if (adicionales !== undefined) tenant.definirAdicionales(adicionales);
    await tenants.guardar(tenant);
    return tenant.id.toString();
  }

  beforeEach(() => {
    tenants = new InMemoryTenantRepository();
  });

  it('dice cuánto se puede y cuánto se lleva usado', async () => {
    const id = await tenantCon('inicio');

    const resultado = await new ConsultarPlanYConsumoUseCase(tenants, consumoDe(2, 1, 45)).execute(id);

    expect(resultado.plan).toBe('inicio');
    expect(resultado.usuarios).toEqual({ usado: 2, tope: 2 });
    expect(resultado.locales).toEqual({ usado: 1, tope: 1 });
    expect(resultado.documentosDelMes).toBe(45);
  });

  it('las personas ya no dependen de los locales que venden (08-11-2026)', async () => {
    const id = await tenantCon('inicio');
    const caso = (localesQueVenden: number) =>
      new ConsultarPlanYConsumoUseCase(tenants, consumoDe(1, 1, 0, localesQueVenden)).execute(id);

    expect((await caso(0)).usuarios.tope).toBe(2);
    expect((await caso(3)).usuarios.tope).toBe(2);
    expect((await caso(3)).usuariosPorLocal).toBeNull();
  });

  it('los adicionales suman al tope, y dice cuánto cuestan al mes', async () => {
    const id = await tenantCon('inicio', { sucursales: 1, usuarios: 3, packs: 2 });

    const resultado = await new ConsultarPlanYConsumoUseCase(tenants, consumoDe(3, 2)).execute(id);

    expect(resultado.locales).toEqual({ usado: 2, tope: 2 });
    expect(resultado.usuarios).toEqual({ usado: 3, tope: 2 + 2 + 3 + 6 });
    expect(resultado.adicionales).toEqual({ sucursales: 1, usuarios: 3, packs: 2 });
    expect(resultado.montoMensualDeAdicionales).toBe(19990 + 3 * 2000 + 2 * 5000);
  });

  it('con una baja programada dice lo vigente, lo que queda y desde cuándo; llegada la fecha ya es lo vigente', async () => {
    const id = await tenantCon('inicio', { sucursales: 2, usuarios: 0, packs: 0 });
    const tenant = await tenants.buscarPorId(UniqueEntityId.desde(id));
    const bajanEl = new Date('2026-12-01T03:00:00Z');
    tenant!.programarBajaDeAdicionales({ sucursales: 1, usuarios: 0, packs: 0 }, bajanEl, new Date('2026-11-11'));
    await tenants.guardar(tenant!);
    const caso = new ConsultarPlanYConsumoUseCase(tenants, consumoDe(1, 1));

    const antes = await caso.execute(id, new Date('2026-11-20'));
    expect(antes.adicionales.sucursales).toBe(2);
    expect(antes.locales.tope).toBe(3);
    expect(antes.adicionalesProximos).toEqual({ sucursales: 1, usuarios: 0, packs: 0 });
    expect(antes.adicionalesBajanEl).toBe(bajanEl.toISOString());

    const despues = await caso.execute(id, new Date('2026-12-02'));
    expect(despues.adicionales.sucursales).toBe(1);
    expect(despues.locales.tope).toBe(2);
    expect(despues.montoMensualDeAdicionales).toBe(19_990);
    expect(despues.adicionalesProximos).toBeNull();
    expect(despues.adicionalesBajanEl).toBeNull();
  });

  it('sin tope se informa como null, no como un número grande', async () => {
    // `Infinity` no sobrevive a JSON: llega como `null` igual, pero por
    // accidente. Dejarlo explícito es lo que permite al front mostrar "sin
    // tope" en vez de "0".
    const id = await tenantCon('pro');

    const resultado = await new ConsultarPlanYConsumoUseCase(tenants, consumoDe(40, 12)).execute(id);

    expect(resultado.usuarios.tope).toBeNull();
    expect(resultado.locales.tope).toBeNull();
  });

  it('no invita a ningún otro plan: lo que se suma son adicionales', async () => {
    const inicio = await tenantCon('inicio');
    const pro = await tenantCon('pro');
    const caso = (id: string) => new ConsultarPlanYConsumoUseCase(tenants, consumoDe(1, 1)).execute(id);

    expect((await caso(inicio)).planQueSigue).toBeNull();
    expect((await caso(pro)).planQueSigue).toBeNull();
  });

  it('lanza si el tenant no existe', async () => {
    await expect(
      new ConsultarPlanYConsumoUseCase(tenants, consumoDe(1, 1)).execute(
        '00000000-0000-4000-8000-000000000099',
      ),
    ).rejects.toThrow(TenantNoEncontradoException);
  });
});
