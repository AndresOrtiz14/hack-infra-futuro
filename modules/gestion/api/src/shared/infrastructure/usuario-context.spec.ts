import { UsuarioContext } from './usuario-context';
import { TenantContext } from './tenant-context';

describe('UsuarioContext (quién hizo cada operación)', () => {
  it('devuelve null fuera de todo scope: los crons y el outbox no tienen usuario', () => {
    expect(UsuarioContext.actual()).toBeNull();
  });

  it('expone el usuario del scope activo', () => {
    UsuarioContext.run('usuario-1', () => {
      expect(UsuarioContext.actual()).toBe('usuario-1');
    });
  });

  it('vuelve a null al salir del scope', () => {
    UsuarioContext.run('usuario-1', () => undefined);
    expect(UsuarioContext.actual()).toBeNull();
  });

  it('acepta null explícito: un request sin token válido no inventa usuario', () => {
    UsuarioContext.run(null, () => {
      expect(UsuarioContext.actual()).toBeNull();
    });
  });

  it('anida con TenantContext sin pisarse: por eso son dos almacenes y no uno', () => {
    TenantContext.run('tenant-a', () => {
      UsuarioContext.run('usuario-1', () => {
        expect(TenantContext.currentTenantId()).toBe('tenant-a');
        expect(UsuarioContext.actual()).toBe('usuario-1');
      });
      // Al salir del scope de usuario, el tenant sigue abierto.
      expect(TenantContext.currentTenantId()).toBe('tenant-a');
      expect(UsuarioContext.actual()).toBeNull();
    });
  });

  it('scopes anidados: el de adentro gana y al salir se restaura el de afuera', () => {
    UsuarioContext.run('cajero', () => {
      UsuarioContext.run('supervisor', () => {
        expect(UsuarioContext.actual()).toBe('supervisor');
      });
      expect(UsuarioContext.actual()).toBe('cajero');
    });
  });

  it('sobrevive a un await: es AsyncLocalStorage, no una variable global', async () => {
    await UsuarioContext.run('usuario-1', async () => {
      await new Promise((r) => setTimeout(r, 5));
      expect(UsuarioContext.actual()).toBe('usuario-1');
    });
  });
});
