import { AdminInicial, AdminInicialPort } from '../../domain/ports/admin-inicial.port';
import { InMemoryConfiguracionTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-configuracion-tenant.repository';
import { InMemorySucursalRepository } from '../../infrastructure/persistence/in-memory/in-memory-sucursal.repository';
import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { RegistrarTenantUseCase } from './registrar-tenant.use-case';

class AdminQueFalla extends AdminInicialPort {
  crear(_datos: AdminInicial): Promise<void> {
    return Promise.reject(new Error('no se pudo crear el usuario'));
  }

  correoVerificadoDeGoogle(): Promise<string | null> {
    return Promise.resolve(null);
  }
}

/** Auditoría 19-10: el alta que fallaba a medias dejaba el negocio con el subdominio tomado. */
describe('RegistrarTenantUseCase, todo o nada', () => {
  it('si falla un paso después de guardar el negocio, se deshace y el error es el del alta', async () => {
    const publisher = { publish: jest.fn().mockResolvedValue(undefined) };
    const deshacer = { deshacer: jest.fn().mockResolvedValue(undefined) };
    const registrar = new RegistrarTenantUseCase(
      new InMemoryTenantRepository(),
      new InMemoryConfiguracionTenantRepository(),
      new InMemorySucursalRepository(),
      publisher,
      new AdminQueFalla(),
      undefined,
      deshacer,
    );

    await expect(
      registrar.execute({ nombre: 'Almacén', subdominio: 'almacen-rosa', rubro: 'generico', admin: { password: 'Mostrador.Norte.2026' } }),
    ).rejects.toThrow('no se pudo crear el usuario');

    expect(deshacer.deshacer).toHaveBeenCalledTimes(1);
    // Y no se publica el tenant.creado de un negocio que ya no está.
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it('si deshacer también falla, el error que sale sigue siendo el del alta', async () => {
    const registrar = new RegistrarTenantUseCase(
      new InMemoryTenantRepository(),
      new InMemoryConfiguracionTenantRepository(),
      new InMemorySucursalRepository(),
      { publish: jest.fn() },
      new AdminQueFalla(),
      undefined,
      { deshacer: jest.fn().mockRejectedValue(new Error('base caída')) },
    );
    await expect(
      registrar.execute({ nombre: 'Almacén', subdominio: 'almacen-rosa', rubro: 'generico', admin: { password: 'Mostrador.Norte.2026' } }),
    ).rejects.toThrow('no se pudo crear el usuario');
  });
});
