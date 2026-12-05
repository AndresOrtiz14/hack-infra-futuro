import { Injectable } from '@nestjs/common';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { ContextoDeNegocioPort } from '../../application/ports/contexto-de-negocio.port';

/**
 * El contexto de negocio real: el `AsyncLocalStorage` que los repositorios
 * consultan para saber sobre qué tenant escribir.
 */
@Injectable()
export class TenantContextAdapter implements ContextoDeNegocioPort {
  enElNegocio<T>(tenantId: string, trabajo: () => Promise<T>): Promise<T> {
    return TenantContext.run(tenantId, trabajo);
  }
}
