import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TokenAcceso } from '@modules/identidad/domain/value-objects/token-acceso.vo';
import { PROPIO_USUARIO_KEY } from './propio-usuario.decorator';

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    // Las rutas marcadas con `@PropioUsuario()` las usa cualquiera sobre su
    // propia cuenta: el cajero tiene que poder cambiarse la contraseña sin
    // pedirle el favor al dueño.
    const esPropia = this.reflector.getAllAndOverride<boolean>(PROPIO_USUARIO_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (esPropia) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const usuario: TokenAcceso = request.user;

    if (!usuario?.esAdmin) {
      throw new ForbiddenException('Se requiere rol de administrador');
    }

    return true;
  }
}
