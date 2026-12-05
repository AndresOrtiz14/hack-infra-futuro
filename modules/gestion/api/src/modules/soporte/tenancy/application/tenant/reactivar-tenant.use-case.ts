import { EventPublisher } from '@shared/application/event-publisher';
import { DIAS_DE_GRACIA_DE_LO_PAGADO, diasDeGraciaDelNegocio } from '../../domain/vigencia-del-plan';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { CodigoEstadoTenant } from '../../domain/value-objects/estado-tenant.vo';
import { TenantNoEncontradoException } from '../../tenancy.exceptions';
import { ScopeDeTenantPort } from '../ports/scope-de-tenant.port';

export interface ReactivarTenantInput {
  tenantId: string;
  /** Reloj por parámetro. Por defecto, ahora. */
  ahora?: Date;
}

/**
 * QUITARLE LA SUSPENSIÓN A UN NEGOCIO (O4-RF6).
 *
 * Vuelve al estado que tenía, y en el mismo paso se le aplica la regla del
 * barrido: si mientras estuvo suspendido se le acabó la prueba o lo pagado,
 * queda en modo consulta al tiro, sin esperar a la medianoche.
 */
export class ReactivarTenantUseCase {
  constructor(
    private readonly tenants: TenantRepository,
    private readonly publisher: EventPublisher,
    private readonly scope: ScopeDeTenantPort,
    private readonly diasDeGracia: () => number,
    /** Días de gracia de lo pagado (02-11-2026). */
    private readonly diasDeGraciaDeLoPagado: () => number = () => DIAS_DE_GRACIA_DE_LO_PAGADO,
  ) {}

  async execute(input: ReactivarTenantInput): Promise<{ estado: CodigoEstadoTenant }> {
    const ahora = input.ahora ?? new Date();
    const gracia = { prueba: this.diasDeGracia(), loPagado: this.diasDeGraciaDeLoPagado(), extraConReintento: 0 };
    const resultado = await this.tenants.modificarPlanConBloqueo(UniqueEntityId.desde(input.tenantId), (tenant) => {
      tenant.reactivar();
      tenant.vencerSiCorresponde(ahora, diasDeGraciaDelNegocio(tenant, gracia, false));
      return true;
    });
    if (resultado === null) {
      throw new TenantNoEncontradoException(input.tenantId);
    }
    const eventos = resultado.tenant.pullDomainEvents();
    if (eventos.length > 0) {
      await this.scope.ejecutarEn(input.tenantId, () => this.publisher.publish(eventos));
    }
    return { estado: resultado.tenant.estado.codigo };
  }
}
