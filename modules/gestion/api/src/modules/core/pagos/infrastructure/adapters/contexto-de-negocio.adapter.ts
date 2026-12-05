import { Injectable } from '@nestjs/common';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { ContextoDeNegocioPort } from '../../application/ports/contexto-de-negocio.port';

/** Cumple `ContextoDeNegocioPort` con el contexto asíncrono real del sistema. */
@Injectable()
export class ContextoDeNegocioAdapter implements ContextoDeNegocioPort {
  negocioActual(): string {
    return TenantContext.currentTenantId();
  }

  ejecutarEn<T>(negocioId: string, trabajo: () => Promise<T>): Promise<T> {
    return TenantContext.run(negocioId, trabajo);
  }
}
