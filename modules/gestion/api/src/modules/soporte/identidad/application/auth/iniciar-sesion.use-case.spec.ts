import { TenantContext } from '@shared/infrastructure/tenant-context';
import { Usuario } from '../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { InMemoryUsuarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-usuario.repository';
import { RegistroDeIntentosEnMemoriaAdapter } from '../../infrastructure/adapters/registro-de-intentos-en-memoria.adapter';
import { CredencialesInvalidasException, DemasiadosIntentosDeEntradaException } from '../../identidad.exceptions';
import { CandadoDeEntrada, lugarDelIntento } from './candado-de-entrada';
import { HASH_DE_RELLENO, HashService, IniciarSesionUseCase } from './iniciar-sesion.use-case';

/**
 * ENTRAR CON USUARIO Y CLAVE: el tope de intentos, y que el tiempo de
 * respuesta no diga si el usuario existe.
 *
 * El usuario `admin` existe en todos los negocios y una IP del local la
 * comparten todos: por eso el bloqueo es de la cuenta (negocio + usuario)
 * desde una IP, y aparte hay un tope por IP contra todas las cuentas.
 */
describe('Iniciar sesión con usuario y clave', () => {
  const EL_SOL = '11111111-1111-4111-8111-111111111111';
  const LA_LUNA = '22222222-2222-4222-8222-222222222222';
  const AHORA = new Date('2026-10-03T12:00:00Z');
  const minutosDespues = (m: number) => new Date(AHORA.getTime() + m * 60_000);

  /** Hash de mentira que además cuenta contra qué se comparó. */
  function hashQueAnota() {
    const comparados: string[] = [];
    const hash: HashService = {
      verificar: (plano, guardado) => {
        comparados.push(guardado);
        return Promise.resolve(guardado === `hash:${plano}`);
      },
    };
    return { hash, comparados };
  }

  async function negocioConAdmin(negocio: string, clave: string, repo = new InMemoryUsuarioRepository()) {
    const admin = Usuario.crear({
      username: NombreUsuario.crear('admin'),
      passwordHash: PasswordHash.crear(`hash:${clave}`),
      esAdmin: true,
    });
    await TenantContext.run(negocio, () => repo.guardar(admin));
    return repo;
  }

  function armar(repo: InMemoryUsuarioRepository) {
    const { hash, comparados } = hashQueAnota();
    const candado = new CandadoDeEntrada(new RegistroDeIntentosEnMemoriaAdapter());
    const caso = new IniciarSesionUseCase(repo, hash, candado);
    /** `comoVino` es el negocio tal como llegó en el `X-Tenant`, que puede venir escrito de otra forma. */
    const entrar = (negocio: string, password: string, ip: string, ahora = AHORA, comoVino = negocio) =>
      TenantContext.run(negocio, () =>
        caso.execute({ username: 'admin', password, ip, negocioId: comoVino }, ahora),
      );
    return { entrar, comparados, candado };
  }

  it('CON UN USUARIO QUE NO EXISTE IGUAL COMPARA UNA VEZ, contra un hash que no abre nada', async () => {
    // Sin esto "no existe" contestaba al instante y "existe con otra clave"
    // tardaba lo que tarda bcrypt: un cronómetro bastaba para listar usuarios.
    const { entrar, comparados } = armar(new InMemoryUsuarioRepository());

    await expect(entrar(EL_SOL, 'la-que-sea', '200.1.1.1')).rejects.toThrow(CredencialesInvalidasException);

    expect(comparados).toEqual([HASH_DE_RELLENO]);
  });

  it('el hash de relleno es un bcrypt de verdad, con el costo de los de verdad', () => {
    expect(HASH_DE_RELLENO).toMatch(/^\$2[aby]\$10\$.{53}$/);
  });

  it('CINCO FALLOS DE LA MISMA CUENTA DESDE LA MISMA IP: la sexta espera, aunque traiga la clave buena', async () => {
    const { entrar } = armar(await negocioConAdmin(EL_SOL, 'clave-buena'));

    for (let i = 0; i < 5; i++) {
      await expect(entrar(EL_SOL, 'mala', '200.1.1.1')).rejects.toThrow(CredencialesInvalidasException);
    }
    // Ni se mira la clave: contestar distinto a la buena diría que se acertó.
    const bloqueado = entrar(EL_SOL, 'clave-buena', '200.1.1.1');
    await expect(bloqueado).rejects.toThrow(DemasiadosIntentosDeEntradaException);
    await expect(entrar(EL_SOL, 'clave-buena', '200.1.1.1')).rejects.toThrow(/Espera 1 minuto o usa Olvidé mi clave/);
  });

  it('el bloqueo es de ESA cuenta desde ESA IP: el dueño entra desde otra, y el admin de otro negocio también', async () => {
    const repo = await negocioConAdmin(LA_LUNA, 'clave-de-la-luna', await negocioConAdmin(EL_SOL, 'clave-buena'));
    const { entrar } = armar(repo);
    for (let i = 0; i < 5; i++) {
      await expect(entrar(EL_SOL, 'mala', '200.1.1.1')).rejects.toThrow(CredencialesInvalidasException);
    }

    await expect(entrar(EL_SOL, 'clave-buena', '190.9.9.9')).resolves.toHaveProperty('payload');
    // `admin` de La Luna es otra cuenta, aunque se llame igual y salga de la misma IP.
    await expect(entrar(LA_LUNA, 'clave-de-la-luna', '200.1.1.1')).resolves.toHaveProperty('payload');
  });

  it('UN EXTRAÑO NO DEJA AFUERA AL DUEÑO: veinte fallos desde otras IP no bloquean la del dueño (#142)', async () => {
    // Antes, 20 fallos de la cuenta desde cualquier IP bloqueaban la cuenta
    // entera: bastaba saber la dirección del negocio para dejar al dueño
    // afuera, una y otra vez.
    const { entrar } = armar(await negocioConAdmin(EL_SOL, 'clave-buena'));
    for (let i = 0; i < 20; i++) {
      await entrar(EL_SOL, 'mala', `10.0.0.${Math.floor(i / 4)}`).catch(() => undefined);
    }

    await expect(entrar(EL_SOL, 'clave-buena', '190.9.9.9')).resolves.toHaveProperty('payload');
  });

  it('EL TOPE POR IP: treinta fallos desde un lugar, contra cuentas distintas, bloquean ese lugar', async () => {
    let repo = new InMemoryUsuarioRepository();
    const negocios = Array.from({ length: 8 }, (_, i) => `3333333${i}-3333-4333-8333-333333333333`);
    for (const negocio of negocios) repo = await negocioConAdmin(negocio, 'clave-buena', repo);
    const { entrar } = armar(repo);
    // Cinco contra el admin de cada negocio, seis negocios: treinta fallos.
    for (const negocio of negocios.slice(0, 6)) {
      for (let i = 0; i < 5; i++) await entrar(negocio, 'mala', '200.1.1.1').catch(() => undefined);
    }

    // Un negocio que no tocó, con la clave buena: espera igual.
    await expect(entrar(negocios[6], 'clave-buena', '200.1.1.1')).rejects.toThrow(DemasiadosIntentosDeEntradaException);
    // Desde otro lugar se entra.
    await expect(entrar(negocios[6], 'clave-buena', '190.9.9.9')).resolves.toHaveProperty('payload');
  });

  it('al lugar le cuentan solo los fallos: cuarenta entradas buenas desde la misma IP no lo bloquean', async () => {
    const { entrar } = armar(await negocioConAdmin(EL_SOL, 'clave-buena'));
    for (let i = 0; i < 40; i++) {
      await expect(entrar(EL_SOL, 'clave-buena', '200.1.1.1')).resolves.toHaveProperty('payload');
    }
  });

  it('ni entrar bien ni cambiar la clave le borran los fallos al lugar', async () => {
    let repo = new InMemoryUsuarioRepository();
    const negocios = Array.from({ length: 7 }, (_, i) => `4444444${i}-4444-4444-8444-444444444444`);
    for (const negocio of negocios) repo = await negocioConAdmin(negocio, 'clave-buena', repo);
    const { entrar, candado } = armar(repo);
    for (const negocio of negocios.slice(0, 5)) {
      for (let i = 0; i < 5; i++) await entrar(negocio, 'mala', '200.1.1.1').catch(() => undefined);
    }
    // El que prueba entra a "su" cuenta y se cambia la clave: no le sirve para empezar de cero.
    await entrar(negocios[5], 'clave-buena', '200.1.1.1');
    await candado.liberarUsuario({ negocioId: negocios[5], username: 'admin', email: null, usuarioId: 'u-5' });
    for (let i = 0; i < 5; i++) await entrar(negocios[5], 'mala', '200.1.1.1').catch(() => undefined);

    await expect(entrar(negocios[6], 'clave-buena', '200.1.1.1')).rejects.toThrow(DemasiadosIntentosDeEntradaException);
  });

  it('EL PRIMER BLOQUEO ES CORTO (un minuto): la cajera con las mayúsculas puestas no espera quince', async () => {
    const { entrar } = armar(await negocioConAdmin(EL_SOL, 'clave-buena'));
    for (let i = 0; i < 5; i++) {
      await expect(entrar(EL_SOL, 'mala', '200.1.1.1')).rejects.toThrow(CredencialesInvalidasException);
    }

    await expect(entrar(EL_SOL, 'clave-buena', '200.1.1.1')).rejects.toThrow('Espera 1 minuto o usa Olvidé mi clave.');
    await expect(entrar(EL_SOL, 'clave-buena', '200.1.1.1', minutosDespues(2))).resolves.toHaveProperty('payload');
  });

  it('el que insiste espera cada vez más: el segundo bloqueo seguido es de cinco minutos', async () => {
    const { entrar } = armar(await negocioConAdmin(EL_SOL, 'clave-buena'));
    for (let i = 0; i < 5; i++) await entrar(EL_SOL, 'mala', '200.1.1.1').catch(() => undefined);
    for (let i = 0; i < 5; i++) await entrar(EL_SOL, 'mala', '200.1.1.1', minutosDespues(2)).catch(() => undefined);

    await expect(entrar(EL_SOL, 'clave-buena', '200.1.1.1', minutosDespues(3))).rejects.toThrow(
      'Espera 4 minutos o usa Olvidé mi clave.',
    );
  });

  it('EL MISMO NEGOCIO ESCRITO DE OTRA FORMA (mayúsculas, llaves, sin guiones) es la misma cuenta', async () => {
    // Postgres acepta todas esas formas como el mismo uuid: con el valor crudo,
    // cada una era un contador nuevo y el tope no frenaba nada.
    const { entrar } = armar(await negocioConAdmin(EL_SOL, 'clave-buena'));
    const formas = [EL_SOL.toUpperCase(), `{${EL_SOL}}`, EL_SOL.replace(/-/g, ''), EL_SOL, EL_SOL.toUpperCase()];
    for (const forma of formas) {
      await expect(entrar(EL_SOL, 'mala', '200.1.1.1', AHORA, forma)).rejects.toThrow(CredencialesInvalidasException);
    }

    await expect(entrar(EL_SOL, 'clave-buena', '200.1.1.1', AHORA, `{${EL_SOL.toUpperCase()}}`)).rejects.toThrow(
      DemasiadosIntentosDeEntradaException,
    );
  });

  it('UNA RÁFAGA EN PARALELO no prueba más de cinco claves desde un lugar', async () => {
    const { entrar, comparados } = armar(await negocioConAdmin(EL_SOL, 'clave-buena'));

    const resultados = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => entrar(EL_SOL, `mala-${i}`, '200.1.1.1')));

    expect(comparados).toHaveLength(5);
    expect(resultados.filter((r) => r.status === 'rejected' && r.reason instanceof DemasiadosIntentosDeEntradaException)).toHaveLength(7);
  });

  it('CAMBIAR LA CLAVE LIBERA LA CUENTA: la cajera bloqueada entra con la nueva al tiro', async () => {
    const repo = await negocioConAdmin(EL_SOL, 'clave-vieja');
    const { entrar, candado } = armar(repo);
    for (let i = 0; i < 5; i++) {
      await entrar(EL_SOL, 'mala', '200.1.1.1').catch(() => undefined);
    }
    await expect(entrar(EL_SOL, 'clave-vieja', '200.1.1.1')).rejects.toThrow(DemasiadosIntentosDeEntradaException);

    const admin = await TenantContext.run(EL_SOL, () => repo.buscarPorUsername(NombreUsuario.crear('admin')));
    admin!.cambiarPasswordHash(PasswordHash.crear('hash:clave-nueva'), minutosDespues(1));
    await TenantContext.run(EL_SOL, () => repo.guardar(admin!));
    await candado.liberarUsuario({ negocioId: EL_SOL, username: 'admin', email: null, usuarioId: admin!.id.toString() });

    await expect(entrar(EL_SOL, 'clave-nueva', '200.1.1.1', minutosDespues(2))).resolves.toHaveProperty('payload');
  });

  it('liberarUsuario borra la cuenta, cada lugar desde donde se intentó y el correo, sin tocar otras cuentas', async () => {
    const repo = await negocioConAdmin(EL_SOL, 'clave-buena');
    const { entrar, candado } = armar(repo);
    for (let i = 0; i < 5; i++) await entrar(EL_SOL, 'mala', '200.1.1.1').catch(() => undefined);
    for (let i = 0; i < 5; i++) await entrar(EL_SOL, 'mala', '190.9.9.9').catch(() => undefined);

    // Sin cambiar la clave: lo único que puede destrabar acá es el borrado.
    await candado.liberarUsuario({ negocioId: EL_SOL, username: 'admin', email: null, usuarioId: 'u-1' });

    await expect(entrar(EL_SOL, 'clave-buena', '200.1.1.1')).resolves.toHaveProperty('payload');
    await expect(entrar(EL_SOL, 'clave-buena', '190.9.9.9')).resolves.toHaveProperty('payload');
  });

  it('y la libera aunque el cambio lo haya hecho otro proceso (el script de soporte): cuenta la fecha del cambio', async () => {
    const repo = await negocioConAdmin(EL_SOL, 'clave-vieja');
    const { entrar } = armar(repo);
    for (let i = 0; i < 5; i++) {
      await entrar(EL_SOL, 'mala', '200.1.1.1').catch(() => undefined);
    }
    // Sin pasar por el candado: solo cambia la fecha guardada en la base.
    const admin = await TenantContext.run(EL_SOL, () => repo.buscarPorUsername(NombreUsuario.crear('admin')));
    admin!.cambiarPasswordHash(PasswordHash.crear('hash:clave-nueva'), new Date(AHORA.getTime() + 10_000));
    await TenantContext.run(EL_SOL, () => repo.guardar(admin!));

    await expect(entrar(EL_SOL, 'clave-nueva', '200.1.1.1', new Date(AHORA.getTime() + 20_000))).resolves.toHaveProperty(
      'payload',
    );
  });

  it('en IPv6 cuenta el /64 entero: estrenar una dirección por intento no da intentos nuevos', async () => {
    const { entrar } = armar(await negocioConAdmin(EL_SOL, 'clave-buena'));
    for (let i = 1; i <= 5; i++) {
      await expect(entrar(EL_SOL, 'mala', `2800:150:1:2::${i.toString(16)}`)).rejects.toThrow(
        CredencialesInvalidasException,
      );
    }
    await expect(entrar(EL_SOL, 'clave-buena', '2800:150:1:2:aaaa:bbbb:cccc:dddd')).rejects.toThrow(
      DemasiadosIntentosDeEntradaException,
    );
  });

  it('lugarDelIntento: IPv4 tal cual, IPv4 escrita como IPv6 como IPv4, IPv6 por su /64', () => {
    expect(lugarDelIntento('200.1.1.1')).toBe('200.1.1.1');
    expect(lugarDelIntento('::ffff:200.1.1.1')).toBe('200.1.1.1');
    expect(lugarDelIntento('2800:150:1:2::9')).toBe('2800:150:1:2::/64');
    expect(lugarDelIntento('2800:0150:0001:0002:aaaa:bbbb:cccc:dddd')).toBe('2800:150:1:2::/64');
    expect(lugarDelIntento('::1')).toBe('0:0:0:0::/64');
    expect(lugarDelIntento(null)).toBe('desconocido');
  });

  it('ENTRAR BIEN BORRA LOS FALLOS: el cajero que se equivocó cuatro veces no arrastra nada', async () => {
    const { entrar } = armar(await negocioConAdmin(EL_SOL, 'clave-buena'));
    for (let i = 0; i < 4; i++) {
      await expect(entrar(EL_SOL, 'mala', '200.1.1.1')).rejects.toThrow(CredencialesInvalidasException);
    }
    await entrar(EL_SOL, 'clave-buena', '200.1.1.1');

    // Si contara los cuatro de antes, el quinto fallo de ahora bloquearía.
    await expect(entrar(EL_SOL, 'mala', '200.1.1.1')).rejects.toThrow(CredencialesInvalidasException);
    await expect(entrar(EL_SOL, 'clave-buena', '200.1.1.1')).resolves.toHaveProperty('payload');
  });

  it('un usuario que no existe también se bloquea: si no, el bloqueo diría cuáles existen', async () => {
    const { entrar } = armar(new InMemoryUsuarioRepository());
    for (let i = 0; i < 5; i++) {
      await expect(entrar(EL_SOL, 'mala', '200.1.1.1')).rejects.toThrow(CredencialesInvalidasException);
    }
    await expect(entrar(EL_SOL, 'mala', '200.1.1.1')).rejects.toThrow(DemasiadosIntentosDeEntradaException);
  });
});
