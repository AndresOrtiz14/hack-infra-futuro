import * as crypto from 'node:crypto';
import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';

/**
 * Para qué sirve este token. Son dos cosas distintas y no se mezclan: uno que
 * pidió verificar su correo no puede terminar cambiando una contraseña.
 */
export type UsoDelToken = 'verificar_correo' | 'recuperar_clave';

export interface TokenDeCorreoProps {
  usuarioId: string;
  uso: UsoDelToken;
  /**
   * EL HASH DEL TOKEN, no el token.
   *
   * Mismo criterio que las contraseñas y por el mismo motivo: si mañana se
   * filtra un respaldo de la base, quien lo tenga podría cambiarle la clave a
   * cualquiera con solo copiar el valor de esta columna. Guardando el hash, lo
   * que hay adentro no sirve para nada.
   */
  tokenHash: string;
  expiraEl: Date;
  /** Cuándo se usó, o `null` si sigue disponible. */
  usadoEl: Date | null;
  /**
   * A QUÉ CORREO SE MANDÓ (29-11-2026, #150 de la lista). El enlace sirve
   * solo mientras la cuenta tenga ese correo: si después se lo cambian, el
   * enlace viejo no confirma el nuevo. `null` en los enlaces de antes.
   */
  correo: string | null;
}

/** Cuánto vale un enlace de recuperación. Corto: es la llave de una cuenta. */
export const HORAS_PARA_RECUPERAR = 2;
/** El de verificar no abre nada, así que puede durar lo que tarde en leerlo. */
export const HORAS_PARA_VERIFICAR = 48;

/**
 * EL ENLACE QUE VA EN UN CORREO.
 *
 * Sirve para dos cosas: confirmar que el correo que dejó es suyo, y dejarlo
 * poner una contraseña nueva cuando se le olvidó la que tenía.
 *
 * Tres reglas, y las tres vienen de lo mismo: este enlace es la llave de una
 * cuenta, y viaja por un canal que no controlamos.
 *
 * 1. SE USA UNA VEZ. Un correo se reenvía, queda en la bandeja del que lo
 *    recibió y a veces en la de un tercero. Que sirva dos veces es que sirva
 *    para siempre.
 * 2. VENCE. El de recuperar dura dos horas: si alguien accede al correo dentro
 *    de un año, ese enlace ya no abre nada.
 * 3. EN LA BASE VIVE SU HASH. Ver `tokenHash`.
 */
export class TokenDeCorreo extends AggregateRoot<TokenDeCorreoProps> {
  private constructor(props: TokenDeCorreoProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /**
   * Crea el token y devuelve TAMBIÉN el valor en claro, que es lo único que se
   * manda por correo y lo único que no queda guardado en ninguna parte.
   *
   * Se devuelve junto y no por un getter a propósito: así el que lo crea tiene
   * que decidir qué hace con él en ese mismo momento, y no hay forma de
   * recuperarlo después.
   */
  static emitir(args: {
    usuarioId: string;
    uso: UsoDelToken;
    ahora: Date;
    /** El correo al que va el enlace. */
    correo?: string | null;
  }): { token: TokenDeCorreo; enClaro: string } {
    const enClaro = crypto.randomBytes(32).toString('base64url');
    const horas = args.uso === 'recuperar_clave' ? HORAS_PARA_RECUPERAR : HORAS_PARA_VERIFICAR;
    return {
      enClaro,
      token: new TokenDeCorreo({
        usuarioId: args.usuarioId,
        uso: args.uso,
        tokenHash: TokenDeCorreo.hashear(enClaro),
        expiraEl: new Date(args.ahora.getTime() + horas * 60 * 60 * 1000),
        usadoEl: null,
        correo: args.correo?.trim().toLowerCase() || null,
      }),
    };
  }

  static desdePersistencia(props: TokenDeCorreoProps, id: UniqueEntityId): TokenDeCorreo {
    return new TokenDeCorreo(props, id);
  }

  /**
   * SHA-256 pelado y no bcrypt, que sería lo correcto para una contraseña.
   *
   * La diferencia está en qué se está protegiendo. Una contraseña la elige una
   * persona, suele ser corta y adivinable, y por eso hay que hacer que probarla
   * cueste. Esto son 32 bytes al azar: no hay diccionario que lo adivine, así
   * que lo único que hace falta es que el valor guardado no sirva tal cual. Y
   * tiene que ser rápido, porque se busca por este hash.
   */
  static hashear(enClaro: string): string {
    return crypto.createHash('sha256').update(enClaro).digest('hex');
  }

  /** Si todavía sirve: ni usado, ni vencido. */
  estaVigente(ahora: Date): boolean {
    return this.props.usadoEl === null && ahora.getTime() < this.props.expiraEl.getTime();
  }

  /**
   * Lo marca usado. Devuelve `false` si ya no servía, para que quien llame no
   * tenga que preguntar antes y arriesgarse a que dos pedidos a la vez lo usen
   * los dos.
   */
  usar(ahora: Date): boolean {
    if (!this.estaVigente(ahora)) {
      return false;
    }
    this.props.usadoEl = ahora;
    return true;
  }

  get usuarioId(): string {
    return this.props.usuarioId;
  }

  get uso(): UsoDelToken {
    return this.props.uso;
  }

  get tokenHash(): string {
    return this.props.tokenHash;
  }

  get expiraEl(): Date {
    return this.props.expiraEl;
  }

  get usadoEl(): Date | null {
    return this.props.usadoEl;
  }

  get correo(): string | null {
    return this.props.correo;
  }

  /**
   * ¿Este enlace es para el correo que la cuenta tiene HOY? Un enlace de antes
   * de que se guardara el correo (`null`) no lo sabe, y contesta `false`.
   */
  esParaElCorreo(actual: string | null | undefined): boolean {
    return this.props.correo !== null && actual != null && this.props.correo === actual.trim().toLowerCase();
  }
}
