import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { secretoDeRenovacion } from '@shared/infrastructure/nest/secretos-jwt';

/** Lo que viaja en los dos tokens de una sesión. */
export interface DatosDeSesion {
  usuarioId: string;
  tenantId: string;
  esAdmin: boolean;
  modulos: string[];
  /** En qué local trabaja; `null` = todos. */
  sucursalId: string | null;
  /**
   * Todos sus locales, el principal primero (24-10-2026). Solo viaja en el
   * token cuando son dos o más: con uno solo la sesión es la de siempre.
   */
  locales?: string[];
}

/**
 * Para qué sirve el token. Se firma en los dos desde que existe el campo, y se
 * rechaza el que se usa donde no va: un token de renovación presentado como
 * acceso, o al revés. Hoy los separa también el secreto (son dos distintos),
 * pero eso depende de que alguien no ponga el mismo valor en las dos variables.
 *
 * Los tokens firmados ANTES no traen el campo y se siguen aceptando: si no, el
 * despliegue sacaría a todos los que están trabajando, empezando por el
 * comerciante que está cobrando.
 */
export type TipoDeToken = 'acceso' | 'renovacion';

/** Lo que trae un token ya verificado: los datos, más lo que agrega la firma. */
export interface ReclamosDeSesion extends Partial<DatosDeSesion> {
  usuarioId: string;
  tenantId: string;
  typ?: TipoDeToken;
  /** Cuándo entró de verdad (segundos), solo en la renovación. */
  inicio?: number;
  /** Cuándo se firmó (segundos). Lo pone `jsonwebtoken` solo. */
  iat?: number;
}

/** Cuánto dura la renovación sin usarse. Se cuenta desde la última renovación. */
export const DURACION_DE_LA_RENOVACION = '7d';

/**
 * CUÁNTO PUEDE DURAR UNA SESIÓN ENTERA, renovándose todos los días.
 *
 * Antes cada renovación daba siete días más, para siempre: un teléfono perdido
 * con la sesión abierta seguía entrando mientras alguien lo usara una vez por
 * semana. Ahora hay techo: noventa días desde que se escribió la clave.
 *
 * Noventa y no treinta: el corte llega en cualquier momento, también con un
 * cliente esperando en la caja, y el computador del mostrador no tiene por qué
 * pedir la clave en medio de una venta todos los meses. Lo que corta de verdad
 * una sesión robada es cambiar la clave, que corta todas al instante.
 */
export const DURACION_MAXIMA_DE_LA_SESION_SEGUNDOS = 90 * 24 * 60 * 60;

const enSegundos = (fecha: Date): number => Math.floor(fecha.getTime() / 1000);

/**
 * FIRMA Y LEE LAS SESIONES. Un solo lugar para las tres puertas que las
 * entregan (contraseña, correo y Google), la renovación y el cambio de la
 * clave propia.
 *
 * Es el mismo token en todos los casos a propósito: cómo entró alguien no
 * cambia lo que puede hacer adentro, y tener dos formas de armar la sesión es
 * la manera segura de que un día una quede sin un permiso que la otra sí revisa.
 */
@Injectable()
export class EmisorDeSesiones {
  private readonly secretoDeRenovacion = secretoDeRenovacion();

  constructor(private readonly jwt: JwtService) {}

  /**
   * El par de tokens. `inicio` es cuándo entró con su clave (en segundos): en
   * una sesión nueva es ahora; al renovar se arrastra el de la sesión original,
   * que es lo que pone el techo de noventa días.
   */
  emitir(datos: DatosDeSesion, ahora: Date = new Date(), inicio: number = enSegundos(ahora)) {
    const base = {
      usuarioId: datos.usuarioId,
      tenantId: datos.tenantId,
      esAdmin: datos.esAdmin,
      modulos: datos.modulos,
      // En qué local trabaja. Viaja en el token para que el middleware no tenga
      // que consultar la base en cada request; `null` = todos los locales.
      sucursalId: datos.sucursalId ?? null,
      // Entre cuáles puede elegir sin volver a entrar (24-10-2026). El
      // middleware solo acepta un local de esta lista.
      ...((datos.locales?.length ?? 0) > 1 ? { locales: datos.locales } : {}),
    };
    const accessToken = this.jwt.sign({ ...base, typ: 'acceso' satisfies TipoDeToken });
    const refreshToken = this.jwt.sign(
      { ...base, typ: 'renovacion' satisfies TipoDeToken, inicio },
      { secret: this.secretoDeRenovacion, expiresIn: DURACION_DE_LA_RENOVACION },
    );
    return { accessToken, refreshToken };
  }

  /**
   * Lee un token de renovación: firma, vencimiento, que sea de renovación y que
   * la sesión no pase de los noventa días. Lo que falle es un 401, que el front
   * entiende como "vuelve a entrar".
   *
   * Devuelve el `inicio` resuelto: el del token, o su `iat` si es un token
   * firmado antes de que existiera el campo.
   */
  leerRenovacion(token: string, ahora: Date = new Date()): ReclamosDeSesion & { inicio: number } {
    let reclamos: ReclamosDeSesion;
    try {
      reclamos = this.jwt.verify<ReclamosDeSesion>(token, { secret: this.secretoDeRenovacion });
    } catch {
      throw new UnauthorizedException('Refresh token inválido o expirado');
    }
    if (reclamos.typ !== undefined && reclamos.typ !== 'renovacion') {
      throw new UnauthorizedException('Ese token no sirve para renovar la sesión');
    }
    const inicio = reclamos.inicio ?? reclamos.iat;
    if (inicio === undefined || enSegundos(ahora) - inicio > DURACION_MAXIMA_DE_LA_SESION_SEGUNDOS) {
      throw new UnauthorizedException('La sesión venció. Vuelve a entrar con tu clave.');
    }
    return { ...reclamos, inicio };
  }
}
