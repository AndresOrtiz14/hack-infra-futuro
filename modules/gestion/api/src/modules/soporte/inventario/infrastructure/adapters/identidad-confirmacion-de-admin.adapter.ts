import { Injectable } from '@nestjs/common';
import { SIN_TENANT, TenantContext } from '@shared/infrastructure/tenant-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { VerificarClaveDeAdminUseCase } from '../../../identidad/application/usuario/verificar-clave-de-admin.use-case';
import { ConfirmacionDeAdminPort } from '../../application/ports/confirmacion-de-admin.port';

/**
 * La clave del administrador, delegada en identidad (que es quien sabe de
 * claves). Inventario manda la clave y recibe sí o no; identidad frena a las
 * cinco malas del mismo usuario.
 */
@Injectable()
export class IdentidadConfirmacionDeAdminAdapter implements ConfirmacionDeAdminPort {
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
