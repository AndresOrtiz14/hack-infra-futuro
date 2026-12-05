import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-jwt';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { secretoDeSesion } from '@shared/infrastructure/nest/secretos-jwt';
import { tokenDeLaSesion } from '@shared/infrastructure/nest/token-de-la-sesion';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { uuidCanonico } from '@shared/domain/uuid-canonico';
import { TokenAcceso } from '@modules/identidad/domain/value-objects/token-acceso.vo';
import { UsuarioRepository } from '@modules/identidad/domain/repositories/usuario.repository';

interface PayloadJwt {
  usuarioId: string;
  tenantId: string;
  esAdmin: boolean;
  modulos: string[];
  /** Para qué es el token. Ausente en los firmados antes de que existiera. */
  typ?: string;
  /** Cuándo se firmó, en segundos. */
  iat?: number;
}

/**
 * Valida el token contra la BASE, no solo su firma.
 *
 * POR QUÉ: el token dura días y lleva `esAdmin` y `modulos` copiados de cuando
 * se emitió. Sin consultar, desactivar a un empleado no le cortaba nada: si dejó
 * la sesión abierta en el celular seguía vendiendo, abriendo caja y viendo los
 * costos hasta que el token venciera solo. Y sacarle un permiso tampoco tenía
 * efecto hasta el día siguiente.
 *
 * Se paga una consulta por request. Es el mismo precio que ya paga cualquier
 * endpoint que toca la base, y compra que "Desactivar" signifique lo que dice.
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  private readonly logger = new Logger(JwtStrategy.name);

  constructor(private readonly usuarios: UsuarioRepository) {
    super({
      // La cabecera se lee con la MISMA función que usa `AuthContextMiddleware`
      // para decidir el negocio de la petición. El extractor de `passport-jwt`
      // aceptaba formas (`bearer` en minúscula, dos espacios, texto después
      // del token) que el middleware no reconocía como sesión.
      jwtFromRequest: (req: { headers: { authorization?: unknown } }) => tokenDeLaSesion(req.headers.authorization),
      ignoreExpiration: false,
      secretOrKey: secretoDeSesion(),
    });
  }

  async validate(payload: PayloadJwt): Promise<TokenAcceso> {
    // Un token de renovación no abre nada: solo sirve en `/auth/refresh`. Los
    // que no traen el campo son de antes y se aceptan (ver `TipoDeToken`).
    if (payload.typ !== undefined && payload.typ !== 'acceso') {
      throw new UnauthorizedException('La sesión ya no es válida');
    }

    // LA SESIÓN DE UN NEGOCIO SOLO VALE SOBRE UNA PETICIÓN DE ESE NEGOCIO.
    //
    // El negocio de la petición lo abrió `AuthContextMiddleware` antes de
    // llegar acá, y todo lo que viene después (repositorios, casos de uso)
    // filtra por él. Hasta el 12-11-2026 nadie comparaba ese negocio con el de
    // la sesión: se daba por hecho que el middleware siempre lo sacaba del
    // token. No era cierto para toda forma de escribir la cabecera, y la sesión
    // de un negocio terminaba operando, con sus permisos de administrador,
    // sobre el negocio que dijera `X-Tenant`.
    //
    // Las dos piezas ya leen la cabecera igual (`tokenDeLaSesion`). Esta
    // comparación es la que hace que, si mañana vuelven a leerla distinto, el
    // resultado sea un 401 y no los datos de otro.
    const negocioDeLaSesion = uuidCanonico(payload.tenantId);
    const negocioDeLaPeticion = TenantContext.currentTenantId();
    if (negocioDeLaSesion === null || negocioDeLaSesion !== negocioDeLaPeticion) {
      this.logger.warn(
        `Sesión del negocio ${negocioDeLaSesion ?? '(sin negocio)'} rechazada: la petición corre sobre ${negocioDeLaPeticion}`,
      );
      throw new UnauthorizedException('La sesión ya no es válida');
    }

    // Se abre el scope con el tenant DEL TOKEN: el repositorio filtra por tenant,
    // así que un id de otra empresa simplemente no aparece.
    const usuario = await TenantContext.run(payload.tenantId, () =>
      this.usuarios.buscarPorId(UniqueEntityId.desde(payload.usuarioId)),
    );

    if (usuario == null || !usuario.activo) {
      throw new UnauthorizedException('La sesión ya no es válida');
    }

    // CAMBIAR LA CLAVE CORTA LAS SESIONES ABIERTAS. Si la sesión se firmó antes
    // del último cambio, es de alguien que entró con la clave vieja: el
    // teléfono que se quedó con la sesión del cajero que ya se fue, o quien vio
    // la clave por encima del hombro.
    if (!usuario.aceptaSesionFirmadaEl(payload.iat)) {
      throw new UnauthorizedException('Tu sesión se cerró porque cambiaron tu clave o tu local. Vuelve a entrar.');
    }

    // Los permisos salen de la BASE y no del token: es lo que hace que sacarle
    // un módulo a alguien tenga efecto ahora, y no cuando venza su sesión.
    return TokenAcceso.crear({
      usuarioId: payload.usuarioId,
      tenantId: payload.tenantId,
      esAdmin: usuario.esAdmin,
      modulos: usuario.modulosPermitidos.map((m) => m.clave),
    });
  }
}
