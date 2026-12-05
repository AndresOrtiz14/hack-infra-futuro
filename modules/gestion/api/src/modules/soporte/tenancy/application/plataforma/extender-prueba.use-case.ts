import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { CodigoEstadoTenant } from '../../domain/value-objects/estado-tenant.vo';
import { TenantNoEncontradoException } from '../../tenancy.exceptions';

export interface ExtenderPruebaInput {
  tenantId: string;
  dias: number;
  /** Reloj por parámetro. Por defecto, ahora. */
  ahora?: Date;
}

export interface ExtenderPruebaOutput {
  estado: CodigoEstadoTenant;
  /** ISO: hasta cuándo va la prueba ahora. */
  pruebaHasta: string;
}

/**
 * EXTENDER LA PRUEBA DE UN NEGOCIO, desde la consola de la plataforma (O4-RF5).
 *
 * La regla (desde cuándo se cuenta, a quién no se le extiende) es del
 * agregado. Acá se aplica con la fila tomada, para no pisar un pago que entre
 * en el mismo segundo.
 */
export class ExtenderPruebaUseCase {
  constructor(private readonly tenants: TenantRepository) {}

  async execute(input: ExtenderPruebaInput): Promise<ExtenderPruebaOutput> {
    const ahora = input.ahora ?? new Date();
    const resultado = await this.tenants.modificarPlanConBloqueo(UniqueEntityId.desde(input.tenantId), (tenant) => {
      tenant.extenderPrueba(input.dias, ahora);
      return true;
    });
    if (resultado === null) {
      throw new TenantNoEncontradoException(input.tenantId);
    }
    const { tenant } = resultado;
    return { estado: tenant.estado.codigo, pruebaHasta: (tenant.trialHasta as Date).toISOString() };
  }
}
