import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantRepository } from '@modules/tenancy/domain/repositories/tenant.repository';
import { PruebaDelNegocioPort } from '../../application/ports/prueba-del-negocio.port';

/** La regla es del agregado (`Tenant.quedoSinPlanPorLaPrueba`); acá solo se lee el negocio. */
@Injectable()
export class TenancyPruebaDelNegocioAdapter extends PruebaDelNegocioPort {
  constructor(private readonly tenants: TenantRepository) {
    super();
  }

  async quedoSinPlanPorLaPrueba(tenantId: string): Promise<boolean> {
    const tenant = await this.tenants.buscarPorId(UniqueEntityId.desde(tenantId));
    return tenant?.quedoSinPlanPorLaPrueba() ?? false;
  }
}
