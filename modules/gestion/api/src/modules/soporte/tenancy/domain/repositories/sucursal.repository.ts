import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Sucursal } from '../entities/sucursal.entity';

/**
 * Puerto de persistencia de `Sucursal`. La implementación aísla por tenant,
 * igual que el resto.
 */
export abstract class SucursalRepository {
  /**
   * `tenantId` explícito SOLO lo usa el alta de un tenant: ahí la casa matriz
   * es del negocio que se está creando, no del que hizo la request. Sin él, el
   * local terminaba colgado del tenant equivocado (o de `__default__` cuando el
   * alta viene sin sesión) y el negocio nuevo nacía sin local.
   */
  abstract guardar(sucursal: Sucursal, tenantId?: string): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<Sucursal | null>;
  /** Todas las del tenant, abiertas y cerradas (la UI de configuración las muestra juntas). */
  abstract listar(): Promise<Sucursal[]>;
  abstract listarActivas(): Promise<Sucursal[]>;
  /**
   * La casa matriz del tenant. Siempre existe: la crea la migración para los
   * tenants que ya estaban y el alta para los nuevos.
   */
  abstract buscarCasaMatriz(): Promise<Sucursal | null>;
  /** Cuántas hay abiertas. Lo usa el tope de sucursales del plan. */
  abstract contarActivas(): Promise<number>;
  /**
   * Los locales abiertos de OTRO negocio que el del contexto (24-10-2026): la
   * consola de la plataforma le cambia el plan a un negocio que no es el suyo.
   */
  abstract contarActivasDe(tenantId: string): Promise<number>;
}
