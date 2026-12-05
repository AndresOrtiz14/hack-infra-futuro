import { Injectable } from '@nestjs/common';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { ScopeDeTenantPort } from '../../application/ports/scope-de-tenant.port';

/** Cumple `ScopeDeTenantPort` con el contexto asíncrono real del sistema. */
@Injectable()
export class ScopeDeTenantAdapter extends ScopeDeTenantPort {
  ejecutarEn<T>(tenantId: string, trabajo: () => Promise<T>): Promise<T> {
    return TenantContext.run(tenantId, trabajo);
  }
}
