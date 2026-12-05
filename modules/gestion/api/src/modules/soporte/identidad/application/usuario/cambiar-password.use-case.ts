import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import {
  ClaveActualRequeridaException,
  PasswordActualIncorrectaException,
  SALIDA_DEL_DUENO_SIN_CLAVE,
  UsuarioNoEncontradoException,
} from '../../identidad.exceptions';
import { uuidCanonico } from '@shared/domain/uuid-canonico';
import { TokenAcceso } from '../../domain/value-objects/token-acceso.vo';
import { ComprobarClaveNuevaUseCase } from './comprobar-clave-nueva.use-case';
import { CandadoDeEntrada } from '../auth/candado-de-entrada';

export interface CambiarPasswordInput {
  id: string;
  /** La clave nueva EN CLARO: se comprueba y se hashea acá, no en el borde. */
  password: string;
  /** El negocio de la sesión, para que la clave no lleve su dirección. */
  negocioId: string | null;
  /** Quien la cambia (el de la sesión): la del dueño la cambia solo él. */
  actorId?: string | null;
  /**
   * La clave que usa hoy, cuando se la cambia A SÍ MISMO por esta ruta
   * (29-11-2026). A otro no se le pide: es el reseteo del mostrador.
   */
  passwordActual?: string;
}

/** Lo que se necesita del hasheo acá: calcular el hash de la nueva y, si es la propia, comprobar la actual. */
export interface HasheadorDeClaveNueva {
  hashear(plano: string): Promise<string>;
  verificar(plano: string, hash: string): Promise<boolean>;
}

/**
 * El admin le pone una clave nueva a otro usuario (el reseteo del mostrador).
 *
 * Recibe la clave en claro y no el hash: hay que comprobarla antes (las más
 * usadas, el nombre de usuario, la dirección del negocio), y para eso hace
 * falta el usuario, que recién se conoce acá.
 *
 * Y CORTA LAS SESIONES de ese usuario: si el admin le cambia la clave es
 * porque algo pasó (se la vieron, dejó de trabajar acá), y que siguiera
 * entrando con la sesión que ya tenía abierta dejaba el cambio a medias.
 */
export class CambiarPasswordUseCase {
  constructor(
    private readonly usuarios: UsuarioRepository,
    private readonly hash: HasheadorDeClaveNueva,
    private readonly comprobar: ComprobarClaveNuevaUseCase = new ComprobarClaveNuevaUseCase(),
    /** Opcional para los tests que no lo necesitan: sin él no se libera nada. */
    private readonly candado?: CandadoDeEntrada,
  ) {}

  /**
   * Devuelve con qué firmarle una sesión nueva a ese usuario: si el admin se
   * puso la clave a sí mismo por esta ruta, sin eso quedaría afuera.
   */
  async execute(input: CambiarPasswordInput, ahora: Date = new Date()): Promise<{ payload: TokenAcceso }> {
    const usuario = await this.usuarios.buscarPorId(UniqueEntityId.desde(input.id));
    if (usuario == null) {
      throw new UsuarioNoEncontradoException(input.id);
    }
    // "Pídeselo a él" no sirve acá: el que perdió la clave es el dueño. Se le
    // dice el camino que sí existe: su correo, o nosotros.
    usuario.protegerAlDueno(input.actorId, 'cambiar su clave', SALIDA_DEL_DUENO_SIN_CLAVE);
    // LA PROPIA, CON LA ACTUAL (29-11-2026). Por esta ruta el administrador se
    // cambiaba su clave sin escribir la que usa: si dejaba la sesión abierta,
    // cualquiera se la cambiaba y lo dejaba afuera de su negocio. Vale lo mismo
    // que en "Mi clave", con el mismo tope de cinco claves actuales malas.
    const esLaPropia = uuidCanonico(input.id) !== null && uuidCanonico(input.id) === uuidCanonico(input.actorId);
    if (esLaPropia) {
      await this.comprobarLaActual(
        usuario.id.toString(),
        input.passwordActual,
        usuario.passwordHash.valor,
        usuario.credencialesCambiadasEl,
        ahora,
      );
    }
    await this.comprobar.execute({
      clave: input.password,
      username: usuario.username.valor,
      negocioId: input.negocioId,
    });
    usuario.cambiarPasswordHash(PasswordHash.crear(await this.hash.hashear(input.password)), ahora);
    await this.usuarios.guardar(usuario);
    // Y LIBERA LA CUENTA. Es el caso de todos los días: la cajera se bloqueó con
    // las mayúsculas puestas, el dueño le pone una clave nueva, y ella tiene
    // que poder entrar ahora, no en quince minutos.
    await this.candado?.liberarUsuario({
      negocioId: input.negocioId,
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

  /** Igual que `CambiarPasswordPropiaUseCase`: se cuenta antes de comparar y se borra si sale bien. */
  private async comprobarLaActual(
    usuarioId: string,
    actual: string | undefined,
    hash: string,
    validoDesde: Date | null,
    ahora: Date,
  ): Promise<void> {
    if (actual === undefined || actual === '') {
      throw new ClaveActualRequeridaException();
    }
    await this.candado?.intentarClavePropia(usuarioId, ahora, validoDesde);
    if (!(await this.hash.verificar(actual, hash))) {
      throw new PasswordActualIncorrectaException();
    }
    await this.candado?.aciertoClavePropia(usuarioId);
  }
}
