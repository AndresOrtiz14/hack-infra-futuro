import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { TenantNoEncontradoException } from '../../tenancy.exceptions';

export interface CubrirPruebaHastaInput {
  tenantId: string;
  /** El día del primer cobro del plan anual: hasta ahí tiene que poder vender. */
  hasta: Date;
}

/**
 * EL MES GRATIS DEL PLAN ANUAL, visto desde el negocio.
 *
 * El dueño dejó la tarjeta para pagar por año y el primer cobro es en un mes.
 * Hasta ese día el negocio sigue en prueba: lo usa el cobro con tarjeta justo
 * antes de crear la suscripción en la pasarela.
 *
 * La regla (a quién sí, y que no suma días) es del agregado
 * (`Tenant.cubrirPruebaHasta`). Acá se aplica con la fila tomada, para no pisar
 * un pago que entre en el mismo segundo. Devuelve si cambió algo.
 */
export class CubrirPruebaHastaUseCase {
  constructor(private readonly tenants: TenantRepository) {}

  async execute(input: CubrirPruebaHastaInput): Promise<boolean> {
    const resultado = await this.tenants.modificarPlanConBloqueo(UniqueEntityId.desde(input.tenantId), (tenant) =>
      tenant.cubrirPruebaHasta(input.hasta),
    );
    if (resultado === null) {
      throw new TenantNoEncontradoException(input.tenantId);
    }
    return resultado.cambiado;
  }
}
