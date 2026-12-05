import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { TokenAcceso } from '../../domain/value-objects/token-acceso.vo';
import { PasswordActualIncorrectaException, UsuarioNoEncontradoException } from '../../identidad.exceptions';
import { ComprobarClaveNuevaUseCase } from './comprobar-clave-nueva.use-case';
import { CandadoDeEntrada } from '../auth/candado-de-entrada';

/**
 * Lo que este caso de uso necesita del hasheo: comprobar la actual y calcular
 * la nueva. `HashService` (el de iniciar sesión) solo declara `verificar`,
 * porque el login no hashea nada; `BcryptHashService` implementa los dos.
 */
export interface HashDePassword {
  verificar(plaintext: string, hash: string): Promise<boolean>;
  hashear(plaintext: string): Promise<string>;
}

export interface CambiarPasswordPropiaInput {
  usuarioId: string;
  passwordActual: string;
  passwordNueva: string;
  /** El negocio de la sesión, para que la clave no lleve su dirección. */
  negocioId?: string | null;
}

/**
 * Lo que hace falta para firmarle una sesión nueva al que se la cambió, igual
 * que en el login: cambiar la clave corta TODAS las sesiones, también la del
 * dispositivo donde se cambió, y sin una nueva lo sacaría a él también.
 */
export interface CambiarPasswordPropiaOutput {
  payload: TokenAcceso;
}

/**
 * El usuario se cambia SU propia contraseña.
 *
 * POR QUÉ ES OTRO CASO DE USO: `CambiarPasswordUseCase` es el reseteo que hace
 * el dueño sobre otro usuario, y por eso no pide la clave anterior. Este lo usa
 * la persona sobre sí misma y SÍ la pide: si el cajero deja la sesión abierta y
 * se va al baño, cualquiera podría cambiarle la clave y quedarse con su usuario
 * (y con su nombre en las ventas).
 *
 * El id sale del token, nunca del cuerpo: si viniera de afuera, esto sería un
 * cambio de contraseña ajena disfrazado.
 *
 * Cambiarla CORTA LAS SESIONES ABIERTAS en otros dispositivos (es para lo que
 * la cambia quien sospecha que se la vieron). Devuelve con qué firmarle una
 * sesión nueva a este dispositivo, para que no lo saque a él también.
 */
export class CambiarPasswordPropiaUseCase {
  constructor(
    private readonly usuarios: UsuarioRepository,
    private readonly hash: HashDePassword,
    private readonly comprobar: ComprobarClaveNuevaUseCase = new ComprobarClaveNuevaUseCase(),
    /** Opcional para los tests que no prueban el tope: sin él no se cuenta nada. */
    private readonly candado?: CandadoDeEntrada,
  ) {}

  async execute(input: CambiarPasswordPropiaInput, ahora: Date = new Date()): Promise<CambiarPasswordPropiaOutput> {
    const usuario = await this.usuarios.buscarPorId(UniqueEntityId.desde(input.usuarioId));
    if (usuario == null) {
      throw new UsuarioNoEncontradoException(input.usuarioId);
    }

    // CON TOPE, como la clave de supervisor: con una sesión ajena abierta (el
    // teléfono olvidado en el mesón), este formulario servía para probar
    // claves hasta dar con la actual, y con ella quedarse con la cuenta. Cinco
    // claves actuales malas en quince minutos, y espera.
    // Se cuenta antes de comparar, y se borra si sale bien.
    await this.candado?.intentarClavePropia(usuario.id.toString(), ahora, usuario.credencialesCambiadasEl);

    const actualCorrecta = await this.hash.verificar(input.passwordActual, usuario.passwordHash.valor);
    if (!actualCorrecta) {
      // NO es un 401: la sesión está bien, lo que está mal es un dato del
      // formulario. Con 401 el cliente cerraba la sesión, así que equivocarse
      // al tipear la clave actual te echaba del sistema.
      throw new PasswordActualIncorrectaException();
    }
    await this.candado?.aciertoClavePropia(usuario.id.toString());

    // Después de la actual, y no antes: a quien no sabe la clave actual no se
    // le cuenta nada sobre la nueva.
    await this.comprobar.execute({
      clave: input.passwordNueva,
      username: usuario.username.valor,
      negocioId: input.negocioId ?? null,
    });

    usuario.cambiarPasswordHash(PasswordHash.crear(await this.hash.hashear(input.passwordNueva)), ahora);
    await this.usuarios.guardar(usuario);
    // Y libera la cuenta: si estaba bloqueada al entrar desde otro lado, la
    // clave nueva ya no tiene nada que ver con esos intentos.
    await this.candado?.liberarUsuario({
      negocioId: input.negocioId ?? null,
      username: usuario.username.valor,
      email: usuario.email?.valor ?? null,
      usuarioId: usuario.id.toString(),
    });
    return {
      payload: TokenAcceso.crear({
        usuarioId: usuario.id.toString(),
        tenantId: '',
        esAdmin: usuario.esAdmin,
        modulos: usuario.modulosPermitidos.map((m) => m.clave),
        sucursalId: usuario.sucursalId,
        locales: usuario.locales,
      }),
    };
  }
}
