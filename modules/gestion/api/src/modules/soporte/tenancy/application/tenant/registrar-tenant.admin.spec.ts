import { AdminInicial, AdminInicialPort } from '../../domain/ports/admin-inicial.port';
import { InMemoryConfiguracionTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-configuracion-tenant.repository';
import { InMemorySucursalRepository } from '../../infrastructure/persistence/in-memory/in-memory-sucursal.repository';
import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { ClaveDelAdminRequeridaException, CuentaDeGoogleInvalidaException } from '../../tenancy.exceptions';
import { RegistrarTenantUseCase } from './registrar-tenant.use-case';
import { ClaveInseguraException } from '@shared/shared.exceptions';

/** Anota a quién se le creó la cuenta, para poder afirmar con qué clave. */
class AdminFalso extends AdminInicialPort {
  readonly creados: AdminInicial[] = [];
  /** Lo que "Google" contesta: un correo, o `null` si rechaza el token. */
  correoDeGoogle: string | null = null;

  async crear(datos: AdminInicial): Promise<void> {
    this.creados.push(datos);
  }

  async correoVerificadoDeGoogle(): Promise<string | null> {
    return this.correoDeGoogle;
  }
}

const publisher = { publish: jest.fn().mockResolvedValue(undefined) };

/**
 * CON QUÉ CLAVE ENTRA EL PRIMER USUARIO DEL NEGOCIO.
 *
 * Hasta hoy salía de una variable de entorno del servidor. Eso funciona cuando
 * el alta la hace el dueño a mano y le dicta la clave al cliente, pero en un
 * registro de verdad significa que o todos los negocios comparten la misma
 * contraseña, o nadie sabe cuál es.
 *
 * Y lo segundo pasó de verdad: al configurar producción se puso una clave
 * aleatoria y se rotó sin anotarla, así que cualquier negocio creado ahí
 * quedaba encerrado afuera. Estos tests fijan que no vuelva a pasar.
 */
describe('RegistrarTenantUseCase, el primer usuario', () => {
  const entornoOriginal = process.env.NODE_ENV;
  let admin: AdminFalso;

  const alta = () => {
    admin = new AdminFalso();
    return new RegistrarTenantUseCase(
      new InMemoryTenantRepository(),
      new InMemoryConfiguracionTenantRepository(),
      new InMemorySucursalRepository(),
      publisher,
      admin,
    );
  };

  const negocio = {
    nombre: 'Minimarket Los Aromos',
    subdominio: 'losaromos',
    rubro: 'almacen',
  };

  afterEach(() => {
    process.env.NODE_ENV = entornoOriginal;
  });

  it('crea el admin con la clave que eligió quien se registra', async () => {
    await alta().execute({ ...negocio, admin: { password: 'unaClaveLarga1' } });

    expect(admin.creados).toHaveLength(1);
    expect(admin.creados[0]).toMatchObject({
      username: 'admin',
      password: 'unaClaveLarga1',
      nombreNegocio: 'Minimarket Los Aromos',
    });
  });

  it('se puede elegir otro nombre de usuario', async () => {
    await alta().execute({
      ...negocio,
      admin: { username: 'rosa', password: 'unaClaveLarga1' },
    });

    expect(admin.creados[0].username).toBe('rosa');
  });

  it('el correo del dueño queda pegado a la persona que va a entrar', async () => {
    // Es el único dato con el que se puede identificar a alguien que perdió su
    // contraseña. Guardarlo solo en la ficha comercial del negocio no alcanza:
    // ahí no dice a qué usuario corresponde.
    await alta().execute({
      ...negocio,
      email: 'rosa@losaromos.cl',
      admin: { password: 'unaClaveLarga1' },
    });

    expect(admin.creados[0].email).toBe('rosa@losaromos.cl');
  });

  it('EN PRODUCCIÓN, SIN CLAVE, NO SE CREA EL NEGOCIO', async () => {
    // Es el caso que dejó un negocio encerrado afuera: nacía con la clave del
    // entorno, que nadie conocía.
    process.env.NODE_ENV = 'production';

    await expect(alta().execute(negocio)).rejects.toThrow(ClaveDelAdminRequeridaException);
    expect(admin.creados).toHaveLength(0);
  });

  it('una clave demasiado corta se rechaza, también fuera de producción', async () => {
    process.env.NODE_ENV = 'test';

    await expect(alta().execute({ ...negocio, admin: { password: 'corta' } })).rejects.toThrow(
      ClaveDelAdminRequeridaException,
    );
  });

  it('UNA CLAVE DE LAS QUE SE ADIVINAN NO CREA EL NEGOCIO: el usuario "admin" es igual en todos', async () => {
    for (const password of ['12345678', 'admin123', 'colocolo', 'LosAromos2026']) {
      await expect(alta().execute({ ...negocio, admin: { password } })).rejects.toThrow(ClaveInseguraException);
      // Se corta antes de crear nada: ni negocio a medias ni subdominio tomado.
      expect(admin.creados).toHaveLength(0);
    }
  });

  it('fuera de producción se puede dar de alta sin clave, para la demo local', async () => {
    process.env.NODE_ENV = 'test';

    const resultado = await alta().execute(negocio);

    expect(resultado.id).toBeDefined();
    // Sin clave elegida, el admin lo crea el handler de `tenant.creado` con la
    // del entorno: acá no se crea ninguno por este camino.
    expect(admin.creados).toHaveLength(0);
  });

  /**
   * REGISTRARSE CON GOOGLE.
   *
   * No choca con "Google no crea usuarios": esa regla protege que nadie se meta
   * a un negocio AJENO, y acá el negocio lo está creando quien se registra.
   */
  describe('registrarse con la cuenta de Google', () => {
    it('el correo sale de Google, no del que se haya tipeado', async () => {
      // Lo tipeado no prueba nada, y ese correo es la llave para recuperar el
      // acceso y para entrar con Google después.
      const caso = alta();
      admin.correoDeGoogle = 'rosa@gmail.com';

      await caso.execute({
        ...negocio,
        email: 'otra-cosa@loquesea.cl',
        googleIdToken: 'lo-que-dio-google',
        admin: { password: 'unaClaveLarga1' },
      });

      expect(admin.creados[0].email).toBe('rosa@gmail.com');
    });

    it('y nace confirmado, así no se le pide confirmar lo que Google ya confirmó', async () => {
      const caso = alta();
      admin.correoDeGoogle = 'rosa@gmail.com';

      await caso.execute({
        ...negocio,
        googleIdToken: 'lo-que-dio-google',
        admin: { password: 'unaClaveLarga1' },
      });

      expect(admin.creados[0].emailVerificado).toBe(true);
    });

    it('LA CLAVE SE SIGUE PIDIENDO: el local abre en una tablet sin Google', async () => {
      process.env.NODE_ENV = 'production';
      const caso = alta();
      admin.correoDeGoogle = 'rosa@gmail.com';

      await expect(
        caso.execute({ ...negocio, googleIdToken: 'lo-que-dio-google' }),
      ).rejects.toThrow(ClaveDelAdminRequeridaException);
    });

    it('UN TOKEN QUE NO VALE CORTA EL ALTA, sin dejar el negocio a medias', async () => {
      // Si fallara después de crear el tenant, quedaría una empresa con el
      // subdominio tomado y sin nadie que pueda entrar.
      const caso = alta();
      admin.correoDeGoogle = null;

      await expect(
        caso.execute({
          ...negocio,
          googleIdToken: 'vencido-o-de-otra-app',
          admin: { password: 'unaClaveLarga1' },
        }),
      ).rejects.toThrow(CuentaDeGoogleInvalidaException);
      expect(admin.creados).toHaveLength(0);
    });

    it('sin Google, el correo tipeado sigue valiendo y sin confirmar', async () => {
      await alta().execute({
        ...negocio,
        email: 'rosa@losaromos.cl',
        admin: { password: 'unaClaveLarga1' },
      });

      expect(admin.creados[0].email).toBe('rosa@losaromos.cl');
      expect(admin.creados[0].emailVerificado).toBe(false);
    });
  });
});
