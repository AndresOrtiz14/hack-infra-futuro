import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { Tenant } from '../../domain/entities/tenant.entity';
import { Rubro } from '../../domain/value-objects/rubro.vo';
import { Subdominio } from '../../domain/value-objects/subdominio.vo';
import { SubdominioInvalidoException, SubdominioReservadoException, SubdominioNoDisponibleException, TenantNoEncontradoException } from '../../tenancy.exceptions';
import { CambiarSubdominioTenantUseCase } from './cambiar-subdominio-tenant.use-case';

/**
 * CAMBIARLE LA DIRECCIÓN A UN NEGOCIO.
 *
 * Lo que estos tests defienden es lo que hace que renombrar sea seguro: que el
 * IDENTIFICADOR no se mueva. Todo lo que el negocio tiene adentro cuelga de él,
 * así que mientras siga siendo el mismo, renombrar no migra ni pierde nada.
 */
describe('Cambiar el subdominio de un negocio', () => {
  const HOY = new Date('2026-08-10T12:00:00Z');

  async function negocioLlamado(subdominio: string) {
    const repo = new InMemoryTenantRepository();
    const tenant = Tenant.crear(
      {
        nombre: 'Minimarket',
        subdominio: Subdominio.crear(subdominio),
        rubro: Rubro.desdeCodigo('almacen'),
        hostnamePrincipal: `${subdominio}.higestio.com`,
      },
      HOY,
    );
    await repo.guardar(tenant);
    return { repo, tenant, caso: new CambiarSubdominioTenantUseCase(repo) };
  }

  it('cambia la dirección SIN cambiar el identificador, que es lo que salva los datos', async () => {
    const { repo, tenant, caso } = await negocioLlamado('minimarket');
    const idAntes = tenant.id.toString();

    const { hostname } = await caso.execute({
      tenantId: idAntes,
      subdominio: 'donclaudiominimarket',
    });

    expect(hostname).toBe('donclaudiominimarket.higestio.com');
    const guardado = await repo.buscarPorSubdominio(Subdominio.crear('donclaudiominimarket'));
    expect(guardado).not.toBeNull();
    // Lo que importa de todo esto: es el MISMO negocio, no uno nuevo.
    expect(guardado?.id.toString()).toBe(idAntes);
  });

  it('el hostname principal se mueve junto con el subdominio', async () => {
    // Si se moviera solo uno, el negocio contestaría por una dirección y
    // mandaría a su gente a otra en los correos.
    const { repo, tenant, caso } = await negocioLlamado('minimarket');

    await caso.execute({ tenantId: tenant.id.toString(), subdominio: 'donclaudiominimarket' });

    const guardado = await repo.buscarPorId(tenant.id);
    expect(guardado?.dominioPrincipal.hostname).toBe('donclaudiominimarket.higestio.com');
  });

  it('LA DIRECCIÓN VIEJA DEJA DE RESOLVER, y hay que saberlo antes de apretar', async () => {
    const { repo, tenant, caso } = await negocioLlamado('minimarket');

    await caso.execute({ tenantId: tenant.id.toString(), subdominio: 'donclaudiominimarket' });

    expect(await repo.buscarPorSubdominio(Subdominio.crear('minimarket'))).toBeNull();
  });

  it('acepta que lo escriban con mayúsculas y lo deja en minúsculas', async () => {
    const { tenant, caso } = await negocioLlamado('minimarket');

    const { hostname } = await caso.execute({
      tenantId: tenant.id.toString(),
      subdominio: 'DonClaudioMinimarket',
    });

    expect(hostname).toBe('donclaudiominimarket.higestio.com');
  });

  it('no se puede tomar una dirección que ya tiene otro negocio', async () => {
    const { repo, tenant, caso } = await negocioLlamado('minimarket');
    await repo.guardar(
      Tenant.crear(
        {
          nombre: 'El Trago',
          subdominio: Subdominio.crear('eltrago'),
          rubro: Rubro.desdeCodigo('botilleria'),
          hostnamePrincipal: 'eltrago.higestio.com',
        },
        HOY,
      ),
    );

    await expect(
      caso.execute({ tenantId: tenant.id.toString(), subdominio: 'eltrago' }),
    ).rejects.toThrow(SubdominioNoDisponibleException);
  });

  it('pedir la que ya tiene no es un error: es apretar dos veces', async () => {
    // Contestarle "está tomada" cuando el que la tiene es él mismo seria
    // mentirle, y el segundo clic de un botón lento es lo mas normal del mundo.
    const { tenant, caso } = await negocioLlamado('minimarket');

    const { hostname } = await caso.execute({
      tenantId: tenant.id.toString(),
      subdominio: 'minimarket',
    });

    expect(hostname).toBe('minimarket.higestio.com');
  });

  it('no deja tomar una palabra reservada de la plataforma', async () => {
    const { tenant, caso } = await negocioLlamado('minimarket');

    await expect(caso.execute({ tenantId: tenant.id.toString(), subdominio: 'admin' })).rejects.toThrow(
      SubdominioReservadoException,
    );
  });

  it('no deja una dirección mal escrita', async () => {
    const { tenant, caso } = await negocioLlamado('minimarket');

    await expect(
      caso.execute({ tenantId: tenant.id.toString(), subdominio: '-donclaudio-' }),
    ).rejects.toThrow(SubdominioInvalidoException);
  });

  it('un negocio que no existe no se renombra', async () => {
    const { caso } = await negocioLlamado('minimarket');

    await expect(
      caso.execute({ tenantId: '00000000-0000-4000-8000-000000000000', subdominio: 'loquesea' }),
    ).rejects.toThrow(TenantNoEncontradoException);
  });
});
