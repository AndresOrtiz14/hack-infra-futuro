import { TenantContext } from '@shared/infrastructure/tenant-context';
import { Usuario } from '../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { InMemoryUsuarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-usuario.repository';
import { RegistroDeIntentosEnMemoriaAdapter } from '../../infrastructure/adapters/registro-de-intentos-en-memoria.adapter';
import {
  ClaveActualRequeridaException,
  DemasiadosIntentosDeEntradaException,
  PasswordActualIncorrectaException,
} from '../../identidad.exceptions';
import { CandadoDeEntrada } from '../auth/candado-de-entrada';
import { CambiarPasswordUseCase } from './cambiar-password.use-case';

/**
 * #143 DE LA LISTA DEL 29-11: EL ADMINISTRADOR SE CAMBIABA SU CLAVE SIN LA
 * ACTUAL.
 *
 * "Mi clave" ya pedía la actual, pero la lista de Usuarios también deja
 * ponerle clave a cualquiera, y eso incluía al propio administrador. Con la
 * sesión abierta en el mostrador, otro le cambiaba la clave y lo dejaba afuera
 * de su negocio. Ahora la propia pide la actual por las dos puertas; a otro
 * usuario no se le pide (es el reseteo de la cajera que se olvidó la suya).
 */
describe('Cambiar la clave desde Usuarios: la propia pide la actual', () => {
  const NEGOCIO = '11111111-1111-4111-8111-111111111111';
  const AHORA = new Date('2026-11-29T12:00:00Z');
  const hash = {
    hashear: (p: string) => Promise.resolve(`hash:${p}`),
    verificar: (p: string, h: string) => Promise.resolve(h === `hash:${p}`),
  };

  let repo: InMemoryUsuarioRepository;
  let admin: Usuario;
  let cajera: Usuario;
  let caso: CambiarPasswordUseCase;

  const enElNegocio = <T>(fn: () => Promise<T>) => TenantContext.run(NEGOCIO, fn);
  const claveDe = async (u: Usuario) =>
    (await enElNegocio(() => repo.buscarPorId(u.id)))!.passwordHash.valor;

  beforeEach(async () => {
    repo = new InMemoryUsuarioRepository();
    admin = Usuario.crear({
      username: NombreUsuario.crear('jefa'),
      passwordHash: PasswordHash.crear('hash:la-de-hoy-2026'),
      esAdmin: true,
    });
    cajera = Usuario.crear({
      username: NombreUsuario.crear('cajera'),
      passwordHash: PasswordHash.crear('hash:la-de-la-cajera'),
      esAdmin: false,
    });
    await enElNegocio(() => repo.guardar(admin));
    await enElNegocio(() => repo.guardar(cajera));
    caso = new CambiarPasswordUseCase(repo, hash, undefined, new CandadoDeEntrada(new RegistroDeIntentosEnMemoriaAdapter()));
  });

  const cambiar = (id: string, extra: { passwordActual?: string } = {}) =>
    enElNegocio(() =>
      caso.execute({ id, password: 'mate-con-sopaipillas', negocioId: NEGOCIO, actorId: admin.id.toString(), ...extra }, AHORA),
    );

  it('SIN LA ACTUAL, la propia no se cambia: CLAVE_ACTUAL_REQUERIDA', async () => {
    await expect(cambiar(admin.id.toString())).rejects.toBeInstanceOf(ClaveActualRequeridaException);
    expect(await claveDe(admin)).toBe('hash:la-de-hoy-2026');
  });

  it('con la actual equivocada tampoco, y sin echarlo de la sesión (409, no 401)', async () => {
    await expect(cambiar(admin.id.toString(), { passwordActual: 'otra' })).rejects.toBeInstanceOf(
      PasswordActualIncorrectaException,
    );
    expect(await claveDe(admin)).toBe('hash:la-de-hoy-2026');
  });

  it('con la actual buena, se cambia', async () => {
    await expect(cambiar(admin.id.toString(), { passwordActual: 'la-de-hoy-2026' })).resolves.toHaveProperty('payload');
    expect(await claveDe(admin)).toBe('hash:mate-con-sopaipillas');
  });

  it('con el mismo tope que "Mi clave": cinco actuales malas y espera', async () => {
    for (let i = 0; i < 5; i++) {
      await cambiar(admin.id.toString(), { passwordActual: `adivina-${i}` }).catch(() => undefined);
    }
    await expect(cambiar(admin.id.toString(), { passwordActual: 'la-de-hoy-2026' })).rejects.toBeInstanceOf(
      DemasiadosIntentosDeEntradaException,
    );
  });

  it('a OTRO usuario no se le pide la actual: es el reseteo del mostrador', async () => {
    await expect(cambiar(cajera.id.toString())).resolves.toHaveProperty('payload');
    expect(await claveDe(cajera)).toBe('hash:mate-con-sopaipillas');
  });
});
