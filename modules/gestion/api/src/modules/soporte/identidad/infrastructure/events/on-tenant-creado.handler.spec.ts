import { Logger } from '@nestjs/common';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { problemaDeLaClave } from '@shared/domain/politica-de-claves';
import { TenantCreado } from '../../../tenancy/domain/events/tenant-creado.event';
import { Usuario } from '../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { InMemoryUsuarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-usuario.repository';
import {
  ADMIN_INICIAL_PASSWORD_DE_DESARROLLO,
  ADMIN_INICIAL_PASSWORD_DEFECTO,
  claveDelAdminSembrado,
  OnTenantCreadoHandler,
} from './on-tenant-creado.handler';

const TENANT = '11111111-1111-4111-8111-111111111111';

/** Un bus que no hace nada: acá se llama al handler a mano. */
const busInerte = { subscribe: () => {} } as never;
/** Hashear de verdad tarda 100 ms por bcrypt y no aporta nada a estas pruebas. */
const hashDePrueba = { hashear: async (clave: string) => `hash(${clave})` } as never;

/**
 * El almacén en memoria está particionado por tenant, igual que la base: sin
 * abrir el scope del negocio, sembrar y leer caen en `__default__` y el test
 * mediría otra cosa. El handler abre el suyo por dentro.
 */
const enElNegocio = <T>(fn: () => Promise<T>): Promise<T> => TenantContext.run(TENANT, fn);

const usuario = (username: string, esAdmin: boolean, activo = true) => {
  const u = Usuario.crear({
    username: NombreUsuario.crear(username),
    nombre: username,
    passwordHash: PasswordHash.crear('hash'),
    esAdmin,
  });
  if (!activo) u.desactivar(false);
  return u;
};

/**
 * EL HALLAZGO QUE FIJA ESTE SPEC (revisión adversaria del 25-08): la siembra
 * del admin preguntaba "¿existe un usuario LLAMADO admin?". El dueño que
 * renombra su usuario a `danilo` —lo que `CorregirUsuarioUseCase` permite, y
 * que libera el nombre— dejaba esa pregunta en "no", así que re-emitir
 * `tenant.creado` (el botón de reparar, sobre un negocio SANO) le fabricaba un
 * segundo administrador, activo, con `ADMIN_INICIAL_PASSWORD`: la misma clave
 * para todos los negocios si viene del entorno.
 *
 * La pregunta correcta es "¿este negocio ya tiene ADMINISTRADOR?".
 */
describe('OnTenantCreadoHandler (identidad) · la siembra del admin no fabrica un segundo dueño', () => {
  let usuarios: InMemoryUsuarioRepository;
  let handler: OnTenantCreadoHandler;

  beforeEach(() => {
    usuarios = new InMemoryUsuarioRepository();
    handler = new OnTenantCreadoHandler(usuarios, busInerte, hashDePrueba);
  });

  const evento = () => new TenantCreado(TENANT, 'Panadería San Juan', 'san-juan', 'generico', new Date());

  it('un negocio de verdad nuevo recibe su admin inicial', async () => {
    await handler.handle(evento());

    const todos = await enElNegocio(() => usuarios.listar());
    expect(todos).toHaveLength(1);
    expect(todos[0].username.valor).toBe('admin');
    expect(todos[0].esAdmin).toBe(true);
  });

  it('si el dueño RENOMBRÓ su admin, reparar NO le crea otro con la clave por defecto', async () => {
    await enElNegocio(() => usuarios.guardar(usuario('danilo', true)));

    await handler.handle(evento());

    const todos = await enElNegocio(() => usuarios.listar());
    expect(todos.map((u) => u.username.valor)).toEqual(['danilo']);
  });

  it('tampoco si el registro eligió otro nombre de usuario para el admin del alta', async () => {
    // `registrar-tenant` crea el primer usuario con el nombre que pidió quien
    // se registra; después publica `tenant.creado`. Con la pregunta vieja, ese
    // evento le agregaba un `admin` que nadie pidió.
    await enElNegocio(() => usuarios.guardar(usuario('claudio.botilleria', true)));

    await handler.handle(evento());

    expect(await enElNegocio(() => usuarios.listar())).toHaveLength(1);
  });

  it('un negocio con administradores DESACTIVADOS tampoco recibe una cuenta nueva a sus espaldas', async () => {
    // Está encerrado afuera, y de eso se sale con un rescate deliberado: no
    // apretando un botón que le deja una cuenta viva con la clave de la
    // plataforma entera.
    await enElNegocio(() => usuarios.guardar(usuario('danilo', true, false)));

    await handler.handle(evento());

    expect(await enElNegocio(() => usuarios.listar())).toHaveLength(1);
  });

  it('los usuarios que NO son admin no cuentan: un negocio con solo vendedores sí necesita la siembra', async () => {
    await enElNegocio(() => usuarios.guardar(usuario('vendedora', false)));

    await handler.handle(evento());

    const todos = await enElNegocio(() => usuarios.listar());
    expect(todos.map((u) => u.username.valor).sort()).toEqual(['admin', 'vendedora']);
  });

  it('un usuario llamado `admin` que no es admin frena la siembra igual: el username es único (RN-02)', async () => {
    await enElNegocio(() => usuarios.guardar(usuario('admin', false)));

    await handler.handle(evento());

    // Sin este guard el INSERT chocaría contra el único y el buzón
    // reintentaría ese choque hasta rendirse.
    expect(await enElNegocio(() => usuarios.listar())).toHaveLength(1);
  });

  it('entregar el evento dos veces deja UN solo admin', async () => {
    await handler.handle(evento());
    await handler.handle(evento());

    expect(await enElNegocio(() => usuarios.listar())).toHaveLength(1);
  });

  it('la clave de desarrollo pasa la misma regla que cualquier clave nueva (RN-33)', () => {
    // Era `ChangeMe123!`: el admin sembrado nacía con una clave que el alta
    // rechaza con `CLAVE_INSEGURA` si alguien la elige.
    expect(problemaDeLaClave(ADMIN_INICIAL_PASSWORD_DE_DESARROLLO, { username: 'admin' })).toBeNull();
  });

  /**
   * #151 DE LA LISTA DEL 29-11. En producción este manejador solo siembra
   * cuando el alta se cortó a la mitad. Antes ese admin nacía con
   * `ADMIN_INICIAL_PASSWORD`, la misma para todos los negocios.
   */
  describe('la clave del admin sembrado', () => {
    const entornoOriginal = process.env.NODE_ENV;
    afterEach(() => {
      process.env.NODE_ENV = entornoOriginal;
    });

    it('EN PRODUCCIÓN, el admin de un alta a medias NO lleva la clave compartida del entorno: lleva una al azar', async () => {
      process.env.NODE_ENV = 'production';
      const hasheadas: string[] = [];
      const anota = {
        hashear: (clave: string) => {
          hasheadas.push(clave);
          return Promise.resolve(`hash(${clave})`);
        },
      } as never;
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

      await new OnTenantCreadoHandler(usuarios, busInerte, anota).handle(evento());

      expect(hasheadas).toHaveLength(1);
      expect(hasheadas[0]).not.toBe(ADMIN_INICIAL_PASSWORD_DEFECTO);
      expect(hasheadas[0]).not.toBe(ADMIN_INICIAL_PASSWORD_DE_DESARROLLO);
      expect(hasheadas[0].length).toBeGreaterThanOrEqual(32);
      // Y queda dicho en el log, para que alguien le reponga la clave.
      expect(String(warn.mock.calls[0][0])).toContain('se cortó a la mitad');
      warn.mockRestore();
    });

    it('cada vez una distinta, y fuera de producción la de siempre (la demo y las pruebas)', () => {
      expect(claveDelAdminSembrado({ NODE_ENV: 'production' })).not.toBe(claveDelAdminSembrado({ NODE_ENV: 'production' }));
      expect(claveDelAdminSembrado({ NODE_ENV: 'test' })).toBe(ADMIN_INICIAL_PASSWORD_DEFECTO);
      expect(claveDelAdminSembrado({})).toBe(ADMIN_INICIAL_PASSWORD_DEFECTO);
    });
  });
});
