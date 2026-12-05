import { Injectable } from '@nestjs/common';
import { SIN_TENANT, TenantContext } from '@shared/infrastructure/tenant-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { VerificarClaveDeAdminUseCase } from '@modules/identidad/application/usuario/verificar-clave-de-admin.use-case';
import { ClaveDeAdminPort } from '../../domain/ports/clave-de-admin.port';

/**
 * La clave del administrador, delegada en identidad. Con el negocio y el
 * usuario de la sesión, para que identidad le anote los intentos fallidos al
 * que está tipeando.
 */
@Injectable()
export class IdentidadClaveDeAdminAdapter implements ClaveDeAdminPort {
  constructor(private readonly verificar: VerificarClaveDeAdminUseCase) {}

  confirmar(clave: string): Promise<boolean> {
    const negocio = TenantContext.currentTenantId();
    return this.verificar.execute({
      clave,
      negocioId: negocio === SIN_TENANT ? null : negocio,
      usuarioId: UsuarioContext.actual(),
    });
  }
}
