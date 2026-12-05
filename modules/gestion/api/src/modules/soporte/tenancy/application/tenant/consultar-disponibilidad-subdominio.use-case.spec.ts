import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { ConsultarDisponibilidadSubdominioUseCase } from './consultar-disponibilidad-subdominio.use-case';
import { RegistrarTenantUseCase } from './registrar-tenant.use-case';
import { InMemoryConfiguracionTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-configuracion-tenant.repository';
import { InMemorySucursalRepository } from '../../infrastructure/persistence/in-memory/in-memory-sucursal.repository';

/**
 * ¿ESTÁ LIBRE ESA DIRECCIÓN?
 *
 * El registro lo pregunta mientras el comerciante escribe. Antes lo deducía de
 * otra pregunta ("¿existe un negocio con este subdominio?"), y por eso las
 * direcciones que no son de nadie pero tampoco se pueden usar (`www`, `api`,
 * `demo`) le figuraban como libres: el formulario decía que sí, la persona
 * terminaba de llenarlo, y recién al apretar el botón se enteraba de que no.
 *
 * Los cuatro estados existen porque cada uno se arregla distinto, y decírselo
 * mal manda a la persona a probar cosas que no van a funcionar.
 */
describe('ConsultarDisponibilidadSubdominioUseCase', () => {
  const tenants = new InMemoryTenantRepository();
  const consultar = new ConsultarDisponibilidadSubdominioUseCase(tenants);

  beforeAll(async () => {
    await new RegistrarTenantUseCase(
      tenants,
      new InMemoryConfiguracionTenantRepository(),
      new InMemorySucursalRepository(),
      { publish: jest.fn().mockResolvedValue(undefined) },
    ).execute({ nombre: 'Los Aromos', subdominio: 'losaromos', rubro: 'almacen' });
  });

  it('una dirección que nadie usa está libre', async () => {
    await expect(consultar.execute('elrincon')).resolves.toEqual({
      subdominio: 'elrincon',
      estado: 'libre',
    });
  });

  it('la de un negocio que ya existe está tomada', async () => {
    await expect(consultar.execute('losaromos')).resolves.toMatchObject({ estado: 'tomado' });
  });

  it('LAS RESERVADAS NO FIGURAN COMO LIBRES', async () => {
    // Es el caso que motivó el endpoint: `www` no pertenece a ningún negocio,
    // así que la pregunta vieja respondía "libre" y el alta fallaba después.
    await expect(consultar.execute('www')).resolves.toMatchObject({ estado: 'reservado' });
    await expect(consultar.execute('api')).resolves.toMatchObject({ estado: 'reservado' });
  });

  it('lo que no puede ser una dirección se distingue de lo que está ocupado', async () => {
    // Dos cosas distintas: esto se arregla borrando el carácter que sobra.
    await expect(consultar.execute('mi negocio')).resolves.toMatchObject({ estado: 'invalido' });
    await expect(consultar.execute('ab')).resolves.toMatchObject({ estado: 'invalido' });
    await expect(consultar.execute('-loco')).resolves.toMatchObject({ estado: 'invalido' });
  });

  it('las mayúsculas y los espacios de los costados no cuentan', async () => {
    // Quien escribe "  LosAromos " está pidiendo la misma dirección.
    await expect(consultar.execute('  LosAromos ')).resolves.toMatchObject({ estado: 'tomado' });
  });
});
