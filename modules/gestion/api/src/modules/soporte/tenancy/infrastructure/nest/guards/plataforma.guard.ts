import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { uuidCanonico } from '@shared/domain/uuid-canonico';

/**
 * Los usuarios de la plataforma: sus identificadores, separados por coma, en
 * `PLATAFORMA_USUARIOS` (D5). Nunca escritos en el código (O4-RN1).
 *
 * Se lee en cada petición: sumar o sacar a alguien es cambiar la variable, y
 * los tests la fijan sin reiniciar la app.
 */
export function usuariosDePlataforma(): ReadonlySet<string> {
  return new Set(
    (process.env.PLATAFORMA_USUARIOS ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter((id) => id !== ''),
  );
}

/**
 * LA PUERTA DE LA CONSOLA DE LA PLATAFORMA (O4-RF1).
 *
 * Deja pasar solo a los usuarios de `PLATAFORMA_USUARIOS`. Lo que protege
 * cruza negocios a propósito (ver los pagos, extender pruebas, suspender), así
 * que el rol de administrador de un negocio no alcanza: un admin es admin de
 * SU negocio, no de los demás.
 *
 * Sin la variable no entra nadie. Es el lado seguro: la consola se ve vacía
 * hasta que alguien decide quién es plataforma.
 *
 * El usuario sale de la sesión ya validada contra la base (`JwtStrategy`): un
 * token de un usuario desactivado no llega hasta acá.
 *
 * Y TIENE QUE SER EL DUEÑO DE SU NEGOCIO (29-11-2026, #161 de la lista). La
 * consola colgaba de un usuario común anotado en la lista: si no era el dueño,
 * otro administrador de su negocio le podía poner una clave nueva o cambiarle
 * el correo y entrar como él, con la consola de todos los negocios. Al dueño
 * nadie más le toca la clave, el correo ni el estado (`protegerAlDueno`), así
 * que exigirlo cierra esa puerta. Se pregunta a la base en cada pedido, como
 * la sesión: la consola no es una ruta de todos los días.
 */
@Injectable()
export class PlataformaGuard implements CanActivate {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const usuario = context.switchToHttp().getRequest<{ user?: { usuarioId?: string; tenantId?: string } }>().user;
    const usuarioId = usuario?.usuarioId;
    if (usuarioId && usuariosDePlataforma().has(usuarioId) && (await this.esDuenoDeSuNegocio(usuarioId, usuario?.tenantId))) {
      return true;
    }
    throw new ForbiddenException('Esto es solo para la plataforma.');
  }

  private async esDuenoDeSuNegocio(usuarioId: string, tenantId: string | undefined): Promise<boolean> {
    const id = uuidCanonico(usuarioId);
    const negocio = uuidCanonico(tenantId ?? '');
    if (id === null || negocio === null) return false;
    const filas: unknown[] = await this.dataSource.query(
      `SELECT 1 FROM identidad_usuarios
        WHERE id = $1 AND tenant_id = $2 AND es_dueno AND es_admin AND activo`,
      [id, negocio],
    );
    return filas.length > 0;
  }
}
