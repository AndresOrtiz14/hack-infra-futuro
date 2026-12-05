import { Injectable } from '@nestjs/common';
import { SIN_TENANT, TenantContext } from '@shared/infrastructure/tenant-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { VerificarClaveDeAdminUseCase } from '../../../identidad/application/usuario/verificar-clave-de-admin.use-case';
import { ConfirmacionDeIdentidadPort } from '../../application/ports/confirmacion-de-identidad.port';

/**
 * La confirmación de identidad, delegada en identidad (que es quien sabe de
 * claves). Tesorería nunca ve el hash: manda la clave, recibe sí o no.
 *
 * Le dice además QUIÉN la está tipeando (el negocio y el usuario de la sesión),
 * que sale del token y no del pedido: con eso identidad lleva la cuenta de las
 * claves malas de ese usuario y lo frena a las cinco.
 */
@Injectable()
export class IdentidadConfirmacionAdapter implements ConfirmacionDeIdentidadPort {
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
