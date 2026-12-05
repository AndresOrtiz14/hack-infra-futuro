import { Injectable } from '@nestjs/common';
import { uuidCanonico } from '@shared/domain/uuid-canonico';
import { VigenciaDelPlanCache } from '@modules/tenancy/infrastructure/nest/vigencia-del-plan.cache';
import { AlcanceDelNegocio, AlcanceDelNegocioPort } from '../../application/ports/alcance-del-negocio.port';

/**
 * Cumple `AlcanceDelNegocioPort` con lo que tenancy ya recuerda medio minuto
 * para el guard del plan (`VigenciaDelPlanCache`): el plan, el estado y los
 * módulos salen de la misma fila y de la misma consulta, y los que cambian el
 * plan o los módulos ya le avisan. Así el guard de módulos no suma una consulta
 * por pedido.
 *
 * Lo que no es un uuid no es ningún negocio y no llega a la base.
 */
@Injectable()
export class TenancyAlcanceDelNegocioAdapter implements AlcanceDelNegocioPort {
  constructor(private readonly vigencia: VigenciaDelPlanCache) {}

  async alcanceDe(tenantId: string): Promise<AlcanceDelNegocio | null> {
    if (uuidCanonico(tenantId) === null) return null;
    return this.vigencia.alcanceDe(tenantId);
  }
}
