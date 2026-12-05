import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { Subdominio } from '../../domain/value-objects/subdominio.vo';

export interface ResolverTenantPorSubdominioOutput {
  id: string;
  nombre: string;
  subdominio: string;
}

/**
 * Resuelve el id (UUID) de un tenant a partir de su subdominio. Es el paso
 * pre-auth que necesita el login: el usuario escribe la "empresa" (subdominio)
 * y el front la traduce al tenantId que después viaja en el header/token.
 * Reutiliza `buscarPorSubdominio` del repo; no muta nada.
 */
export class ResolverTenantPorSubdominioUseCase {
  constructor(private readonly tenants: TenantRepository) {}

  async execute(subdominio: string): Promise<ResolverTenantPorSubdominioOutput | null> {
    let vo: Subdominio;
    try {
      vo = Subdominio.crear(subdominio);
    } catch {
      return null; // formato inválido → tratamos como inexistente
    }
    const tenant = await this.tenants.buscarPorSubdominio(vo);
    if (tenant == null) {
      return null;
    }
    return {
      id: tenant.id.toString(),
      nombre: tenant.nombre,
      subdominio: tenant.subdominio.valor,
    };
  }
}
