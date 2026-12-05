import { TenantContext } from '@shared/infrastructure/tenant-context';
import { EmisorFiscal } from '../../../domain/datos-dte-origen';
import { EmisorRepository } from '../../../domain/repositories/emisor.repository';

/** Adapter en memoria de `EmisorRepository` (tests y modo sin base). */
export class InMemoryEmisorRepository implements EmisorRepository {
  private readonly porTenant = new Map<string, EmisorFiscal>();

  async buscar(): Promise<EmisorFiscal | null> {
    return this.porTenant.get(TenantContext.currentTenantId()) ?? null;
  }

  async guardar(emisor: EmisorFiscal): Promise<void> {
    this.porTenant.set(TenantContext.currentTenantId(), emisor);
  }
}
