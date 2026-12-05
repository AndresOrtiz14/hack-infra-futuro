import { InMemoryConfiguracionTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-configuracion-tenant.repository';
import { ConfiguracionTenant } from '../../domain/entities/configuracion-tenant.entity';
import { Rubro } from '../../domain/value-objects/rubro.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ActualizarDatosNegocioUseCase } from './actualizar-datos-negocio.use-case';
import { ConsultarConfiguracionUseCase } from './consultar-configuracion.use-case';
import { ConfiguracionTenantNoEncontradaException, SoloElDuenoCambiaElCorreoException } from '../../tenancy.exceptions';

const TENANT = '00000000-0000-4000-8000-000000000001';

/**
 * Los datos del local que salen en el ticket. Sin ellos, el papel salía con el
 * nombre de la empresa y nada más: el cliente que quería cambiar algo no sabía
 * a qué local volver ni a qué teléfono llamar.
 */
describe('ActualizarDatosNegocioUseCase', () => {
  let configuraciones: InMemoryConfiguracionTenantRepository;
  let actualizar: ActualizarDatosNegocioUseCase;

  const leer = () => new ConsultarConfiguracionUseCase(configuraciones).execute({ tenantId: TENANT });

  beforeEach(async () => {
    configuraciones = new InMemoryConfiguracionTenantRepository();
    await configuraciones.guardar(
      ConfiguracionTenant.crear(UniqueEntityId.desde(TENANT), Rubro.ALMACEN),
    );
    actualizar = new ActualizarDatosNegocioUseCase(configuraciones);
  });

  it('guarda los datos del local que salen en el ticket', async () => {
    await actualizar.execute({
      tenantId: TENANT,
      nombreFantasia: 'Almacén Doña Rosa',
      direccion: 'Av. Alemania 1234',
      telefono: '+56 41 234 5678',
      mensajePie: 'Cambios dentro de 30 días con boleta',
    });

    expect(await leer()).toMatchObject({
      nombreFantasia: 'Almacén Doña Rosa',
      direccionNegocio: 'Av. Alemania 1234',
      telefonoNegocio: '+56 41 234 5678',
      mensajePieTicket: 'Cambios dentro de 30 días con boleta',
    });
  });

  it('lo que no viene NO se toca', async () => {
    await actualizar.execute({ tenantId: TENANT, nombreFantasia: 'Almacén Doña Rosa', telefono: '912345678' });

    await actualizar.execute({ tenantId: TENANT, telefono: '987654321' });

    const c = await leer();
    expect(c?.telefonoNegocio).toBe('987654321');
    expect(c?.nombreFantasia).toBe('Almacén Doña Rosa');
  });

  it('vacío o null borran el dato a propósito', async () => {
    await actualizar.execute({ tenantId: TENANT, telefono: '912345678', direccion: 'Av. Alemania 1234' });

    await actualizar.execute({ tenantId: TENANT, telefono: '', direccion: null });

    const c = await leer();
    expect(c?.telefonoNegocio).toBeNull();
    expect(c?.direccionNegocio).toBeNull();
  });

  it('los espacios no cuentan como dato', async () => {
    await actualizar.execute({ tenantId: TENANT, nombreFantasia: '   ' });

    expect((await leer())?.nombreFantasia).toBeNull();
  });

  it('guarda el logo y también lo saca', async () => {
    const logo = 'data:image/png;base64,iVBORw0KGgo=';

    await actualizar.execute({ tenantId: TENANT, logo });
    expect((await leer())?.logo).toBe(logo);

    await actualizar.execute({ tenantId: TENANT, logo: null });
    expect((await leer())?.logo).toBeNull();
  });

  it('no tocar el logo lo deja como estaba', async () => {
    const logo = 'data:image/png;base64,iVBORw0KGgo=';
    await actualizar.execute({ tenantId: TENANT, logo });

    await actualizar.execute({ tenantId: TENANT, telefono: '912345678' });

    expect((await leer())?.logo).toBe(logo);
  });

  it('404 si el tenant no tiene configuración', async () => {
    await expect(
      actualizar.execute({ tenantId: '00000000-0000-4000-8000-000000000099', telefono: '1' }),
    ).rejects.toThrow(ConfiguracionTenantNoEncontradaException);
  });

  // Auditoría 19-10: cualquier administrador cambiaba el correo del negocio,
  // que es con el que el dueño recupera su cuenta.
  describe('el correo del negocio lo cambia solo el dueño', () => {
    const dueno = { puedeTocarLoDelDueno: (id: string) => Promise.resolve(id === 'dueno') };
    const conDueno = () => new ActualizarDatosNegocioUseCase(configuraciones, undefined, dueno);

    it('otro administrador no lo cambia; el dueño sí', async () => {
      await conDueno().execute({ tenantId: TENANT, email: 'dueno@negocio.cl', actorId: 'dueno' });
      await expect(
        conDueno().execute({ tenantId: TENANT, email: 'otro@negocio.cl', actorId: 'encargado' }),
      ).rejects.toThrow(SoloElDuenoCambiaElCorreoException);
      expect((await leer())?.emailNegocio).toBe('dueno@negocio.cl');
    });

    it('si manda el mismo correo junto con lo demás, no es un cambio y pasa', async () => {
      await conDueno().execute({ tenantId: TENANT, email: 'dueno@negocio.cl', actorId: 'dueno' });
      await expect(
        conDueno().execute({ tenantId: TENANT, email: 'Dueno@Negocio.cl ', telefono: '912345678', actorId: 'encargado' }),
      ).resolves.toBeUndefined();
    });
  });
});
