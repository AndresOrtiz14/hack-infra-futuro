import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Tenant } from '../entities/tenant.entity';
import { Subdominio } from '../value-objects/subdominio.vo';

/**
 * Puerto de persistencia del agregado Tenant.
 *
 * La unicidad del subdominio (RN-04) es responsabilidad de este puerto:
 * el caso de uso consulta `existeSubdominio` antes de crear (y la
 * implementación además respalda con un unique index).
 */
export abstract class TenantRepository {
  abstract guardar(tenant: Tenant): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<Tenant | null>;
  abstract buscarPorSubdominio(subdominio: Subdominio): Promise<Tenant | null>;
  abstract existeSubdominio(subdominio: Subdominio): Promise<boolean>;
  /**
   * Los negocios cuya fecha de vencimiento es anterior a `limite`: en prueba
   * con `trialHasta` antes del límite, o activos con `pagadoHasta` antes del
   * límite. Un activo sin `pagadoHasta` no aparece nunca (D6).
   *
   * Es la lista de CANDIDATOS del barrido diario (vencer y avisar): la decisión
   * de verdad se toma después, con la fila tomada, en `modificarPlanConBloqueo`.
   *
   * Con `tambienEnConsulta`, también los que están en modo consulta después de
   * haber pagado (con `pagadoHasta` antes del límite): es para el aviso de que
   * pasó a modo consulta (29-11-2026, #159). El barrido que vence no los pide.
   */
  abstract buscarConVencimientoAntesDe(limite: Date, opciones?: { tambienEnConsulta?: boolean }): Promise<Tenant[]>;
  /**
   * Lee el negocio con su fila tomada, le aplica `cambio` y, si `cambio`
   * devuelve `true`, guarda el estado del plan (y encola sus eventos) en la
   * misma transacción. `null` si el negocio no existe.
   *
   * Existe porque el barrido y la consola deciden sobre el plan de un negocio
   * que un pago puede estar cambiando en ese mismo segundo: con un `guardar`
   * de lo leído antes, el barrido devolvía a modo consulta a quien acababa de
   * pagar.
   */
  abstract modificarPlanConBloqueo(
    id: UniqueEntityId,
    cambio: (tenant: Tenant) => boolean,
  ): Promise<{ tenant: Tenant; cambiado: boolean } | null>;
}
