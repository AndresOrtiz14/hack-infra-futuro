import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryUsuarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-usuario.repository';
import { RegistrarUsuarioUseCase } from './registrar-usuario.use-case';
import { CorregirUsuarioUseCase } from './corregir-usuario.use-case';
import { CambiarPasswordPropiaUseCase, HashDePassword } from './cambiar-password-propia.use-case';
import { ClaveInseguraException } from '@shared/shared.exceptions';
import { RegistroDeIntentosEnMemoriaAdapter } from '../../infrastructure/adapters/registro-de-intentos-en-memoria.adapter';
import { CandadoDeEntrada } from '../auth/candado-de-entrada';
import { EstadoDelLocal, LocalesDelNegocioPort } from '../ports/locales-del-negocio.port';
import { ActivarUsuarioUseCase } from './activar-usuario.use-case';
import { DesactivarUsuarioUseCase } from './desactivar-usuario.use-case';
import {
  LocalNoDisponibleException,
  LocalObligatorioException,
  DemasiadosIntentosDeEntradaException,
  PasswordActualIncorrectaException,
  UsernameDuplicadoException,
  UsuarioNoEncontradoException,
} from '../../identidad.exceptions';

/**
 * Hasheo de mentira pero con la misma forma: "hash:X" verifica contra "X". Lo
 * que importa probar acá es la REGLA (pide la actual, la nueva reemplaza), no
 * el bcrypt.
 */
const HASH_FALSO: HashDePassword = {
  hashear: async (texto) => `hash:${texto}`,
  verificar: async (texto, hash) => hash === `hash:${texto}`,
};

describe('Corregir un usuario y cambiar la propia contraseña', () => {
  let usuarios: InMemoryUsuarioRepository;
  let publisher: InMemoryEventPublisher;
  let corregir: CorregirUsuarioUseCase;
  let cambiarPropia: CambiarPasswordPropiaUseCase;

  const registrar = (input: Record<string, unknown> = {}) =>
    new RegistrarUsuarioUseCase(usuarios, publisher).execute({
      username: 'maria',
      passwordHash: 'hash:clave-de-maria',
      nombre: 'Maria Perez',
      ...input,
    } as never);

  const leer = async (id: string) => {
    const u = await usuarios.buscarPorId(UniqueEntityId.desde(id));
    if (u === null) throw new Error('no encontrado');
    return u;
  };

  beforeEach(() => {
    usuarios = new InMemoryUsuarioRepository();
    publisher = new InMemoryEventPublisher();
    corregir = new CorregirUsuarioUseCase(usuarios);
    cambiarPropia = new CambiarPasswordPropiaUseCase(usuarios, HASH_FALSO);
  });

  describe('corregir los datos', () => {
    it('corrige el nombre mal escrito sin tocar nada más', async () => {
      const { id } = await registrar({ email: 'maria@negocio.cl' });

      await corregir.execute({ id, nombre: 'María Pérez' });

      const u = await leer(id);
      expect(u.nombre).toBe('María Pérez');
      expect(u.username.valor).toBe('maria');
      expect(u.email?.valor).toBe('maria@negocio.cl');
    });

    it('cambia el usuario con el que entra', async () => {
      const { id } = await registrar();

      await corregir.execute({ id, username: 'mperez' });

      expect((await leer(id)).username.valor).toBe('mperez');
    });

    it('reenviar el mismo usuario no choca contra sí mismo', async () => {
      const { id } = await registrar();

      await expect(corregir.execute({ id, username: 'maria', nombre: 'Otra' })).resolves.toMatchObject({
        sesionesCortadas: false,
      });
    });

    it('no deja tomar el usuario de otra persona', async () => {
      await registrar({ username: 'jose', nombre: 'Jose' });
      const { id } = await registrar();

      await expect(corregir.execute({ id, username: 'jose' })).rejects.toThrow(
        UsernameDuplicadoException,
      );
    });

    it('el usuario duplicado falla ANTES de cambiar el nombre', async () => {
      await registrar({ username: 'jose', nombre: 'Jose' });
      const { id } = await registrar();

      await expect(corregir.execute({ id, username: 'jose', nombre: 'Nombre nuevo' })).rejects.toThrow();

      expect((await leer(id)).nombre).toBe('Maria Perez');
    });

    it('vacío o null le sacan el correo', async () => {
      const { id } = await registrar({ email: 'maria@negocio.cl' });

      await corregir.execute({ id, email: null });

      expect((await leer(id)).email).toBeNull();
    });

    it('404 si el usuario no existe', async () => {
      await expect(
        corregir.execute({ id: '00000000-0000-4000-8000-000000000099', nombre: 'X' }),
      ).rejects.toThrow(UsuarioNoEncontradoException);
    });
  });

  describe('el local donde trabaja', () => {
    const CENTRO = '11111111-1111-4111-8111-111111111111';
    const NORTE = '22222222-2222-4222-8222-222222222222';
    const CERRADO = '33333333-3333-4333-8333-333333333333';
    const DE_OTRO_NEGOCIO = '44444444-4444-4444-8444-444444444444';

    /** Los locales del negocio de la sesión: un local de otro negocio no aparece. */
    class LocalesFalsos extends LocalesDelNegocioPort {
      constructor(private readonly locales: Record<string, EstadoDelLocal>) {
        super();
      }
      estado(id: string): Promise<EstadoDelLocal> {
        return Promise.resolve(this.locales[id] ?? 'no-existe');
      }
      cuantosAbiertos(): Promise<number> {
        return Promise.resolve(Object.values(this.locales).filter((e) => e === 'abierto').length);
      }
    }
    const dosLocales = () => new LocalesFalsos({ [CENTRO]: 'abierto', [NORTE]: 'abierto', [CERRADO]: 'cerrado' });

    it('asigna un local abierto del negocio y le corta las sesiones', async () => {
      const { id } = await registrar();
      const ahora = new Date('2026-10-18T15:00:00Z');

      const r = await new CorregirUsuarioUseCase(usuarios, dosLocales()).execute({ id, sucursalId: NORTE }, ahora);

      expect(r.sesionesCortadas).toBe(true);
      expect(r.payload.sucursalId).toBe(NORTE);
      const u = await leer(id);
      expect(u.sucursalId).toBe(NORTE);
      expect(u.credencialesCambiadasEl).toEqual(ahora);
    });

    it('un local de otro negocio NO se asigna', async () => {
      // Antes se guardaba cualquier valor y la persona quedaba sin poder operar.
      const { id } = await registrar({ sucursalId: null });

      await expect(
        new CorregirUsuarioUseCase(usuarios, dosLocales()).execute({ id, sucursalId: DE_OTRO_NEGOCIO, nombre: 'Otra' }),
      ).rejects.toThrow(LocalNoDisponibleException);

      const u = await leer(id);
      expect(u.sucursalId).toBeNull();
      expect(u.nombre).toBe('Maria Perez');
      expect(u.credencialesCambiadasEl).toBeNull();
    });

    it('un local cerrado tampoco', async () => {
      const { id } = await registrar();

      await expect(
        new CorregirUsuarioUseCase(usuarios, dosLocales()).execute({ id, sucursalId: CERRADO }),
      ).rejects.toThrow('cerrado');
    });

    it('con dos locales, «Todos los locales» es solo para el administrador', async () => {
      const { id } = await registrar({ sucursalId: CENTRO });
      const corregirConLocales = new CorregirUsuarioUseCase(usuarios, dosLocales());

      await expect(corregirConLocales.execute({ id, sucursalId: null })).rejects.toThrow(LocalObligatorioException);

      const admin = await registrar({ username: 'duena', esAdmin: true, sucursalId: CENTRO });
      await expect(corregirConLocales.execute({ id: admin.id, sucursalId: null })).resolves.toMatchObject({
        sesionesCortadas: true,
      });
    });

    it('con un solo local, quien no es admin puede quedar sin local (se le asume ese al entrar)', async () => {
      const { id } = await registrar({ sucursalId: CENTRO });
      const unLocal = new LocalesFalsos({ [CENTRO]: 'abierto' });

      await new CorregirUsuarioUseCase(usuarios, unLocal).execute({ id, sucursalId: null });

      expect((await leer(id)).sucursalId).toBeNull();
    });

    it('el alta también valida el local', async () => {
      const conLocales = (input: { sucursalId?: string | null }) =>
        new RegistrarUsuarioUseCase(usuarios, publisher, undefined, dosLocales()).execute({
          username: 'jose',
          passwordHash: 'hash:x',
          ...input,
        });

      await expect(conLocales({ sucursalId: DE_OTRO_NEGOCIO })).rejects.toThrow(LocalNoDisponibleException);
      await expect(conLocales({})).rejects.toThrow(LocalObligatorioException);
      const { id } = await conLocales({ sucursalId: NORTE });
      expect((await leer(id)).sucursalId).toBe(NORTE);
    });

    it('al reactivar a alguien cuyo local se cerró, se la suelta de ese local', async () => {
      const { id } = await registrar({ sucursalId: CENTRO });
      await registrar({ username: 'duena', esAdmin: true });
      await new DesactivarUsuarioUseCase(usuarios, publisher).execute({ id });

      const yaCerrado = new LocalesFalsos({ [CENTRO]: 'cerrado', [NORTE]: 'abierto' });
      await new ActivarUsuarioUseCase(usuarios, publisher, yaCerrado).execute({ id });

      expect((await leer(id)).sucursalId).toBeNull();
    });
  });

  describe('cambiar la contraseña propia', () => {
    it('con la clave actual correcta, la reemplaza', async () => {
      const { id } = await registrar();

      await cambiarPropia.execute({
        usuarioId: id,
        passwordActual: 'clave-de-maria',
        passwordNueva: 'clave-nueva-2026',
      });

      expect((await leer(id)).passwordHash.valor).toBe('hash:clave-nueva-2026');
    });

    it('sin la clave actual NO la cambia', async () => {
      // La sesión abierta en el mostrador no alcanza para quedarse con la cuenta.
      const { id } = await registrar();

      await expect(
        cambiarPropia.execute({
          usuarioId: id,
          passwordActual: 'la-que-adivine',
          passwordNueva: 'clave-nueva-2026',
        }),
      ).rejects.toThrow(PasswordActualIncorrectaException);

      expect((await leer(id)).passwordHash.valor).toBe('hash:clave-de-maria');
    });

    it('CORTA LAS OTRAS SESIONES y devuelve con qué firmarle una nueva a este dispositivo', async () => {
      const { id } = await registrar();
      const ahora = new Date('2026-10-03T12:00:00Z');

      const { payload } = await cambiarPropia.execute(
        { usuarioId: id, passwordActual: 'clave-de-maria', passwordNueva: 'clave-nueva-2026' },
        ahora,
      );

      expect((await leer(id)).credencialesCambiadasEl).toEqual(ahora);
      expect(payload.usuarioId).toBe(id);
    });

    it('una clave nueva de las que se adivinan, o con su usuario adentro, no entra (y la vieja sigue)', async () => {
      const { id } = await registrar();

      for (const passwordNueva of ['12345678', 'Maria2026!']) {
        await expect(
          cambiarPropia.execute({ usuarioId: id, passwordActual: 'clave-de-maria', passwordNueva }),
        ).rejects.toThrow(ClaveInseguraException);
      }
      expect((await leer(id)).passwordHash.valor).toBe('hash:clave-de-maria');
      expect((await leer(id)).credencialesCambiadasEl).toBeNull();
    });

    it('CON TOPE: cinco claves actuales malas y espera, aunque la sexta sea la buena', async () => {
      // Con una sesión ajena abierta, este formulario servía para probar claves
      // hasta dar con la actual.
      const { id } = await registrar();
      const conTope = new CambiarPasswordPropiaUseCase(
        usuarios,
        HASH_FALSO,
        undefined,
        new CandadoDeEntrada(new RegistroDeIntentosEnMemoriaAdapter()),
      );
      const intentar = (passwordActual: string) =>
        conTope.execute({ usuarioId: id, passwordActual, passwordNueva: 'clave-nueva-2026' });

      for (let i = 0; i < 5; i++) {
        await expect(intentar(`adivinanza-${i}`)).rejects.toThrow(PasswordActualIncorrectaException);
      }
      await expect(intentar('clave-de-maria')).rejects.toThrow(DemasiadosIntentosDeEntradaException);
      expect((await leer(id)).passwordHash.valor).toBe('hash:clave-de-maria');
    });

    it('404 si el usuario del token ya no existe', async () => {
      await expect(
        cambiarPropia.execute({
          usuarioId: '00000000-0000-4000-8000-000000000099',
          passwordActual: 'x',
          passwordNueva: 'clave-nueva-2026',
        }),
      ).rejects.toThrow(UsuarioNoEncontradoException);
    });
  });
});
