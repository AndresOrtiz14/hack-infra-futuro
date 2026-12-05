import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantScopedStore } from './tenant-scoped-store';

/**
 * Base de los repositorios en memoria: almacena agregados por id (upsert) y
 * resuelve `guardar` / `buscarPorId`, idénticos en todos los módulos. Cada
 * repositorio concreto extiende esto e implementa sus finders propios (listar
 * activos, buscar por RUT, etc.) usando el helper `todos()` o `this.store`.
 *
 * El almacenamiento está particionado por tenant (TenantScopedStore): cada
 * empresa ve solo sus datos, igual que los adapters TypeORM, que filtran por
 * `currentTenantId()` en cada consulta. Los dos respetan el mismo contrato (el
 * puerto), y por eso un caso de uso no sabe con cuál está corriendo.
 *
 * Hoy estos repos son SOLO dobles de test: ningún módulo Nest los cablea.
 */
export abstract class InMemoryRepository<T extends { id: UniqueEntityId }> {
  private readonly _store = new TenantScopedStore<T>();

  /** Mapa del tenant activo. Los finders concretos lo leen directo si lo necesitan. */
  protected get store(): Map<string, T> {
    return this._store.current();
  }

  async guardar(agregado: T): Promise<void> {
    this.store.set(agregado.id.toString(), agregado);
  }

  async buscarPorId(id: UniqueEntityId): Promise<T | null> {
    return this.store.get(id.toString()) ?? null;
  }

  /** Todos los agregados del tenant activo (para que los finders filtren). */
  protected todos(): T[] {
    return [...this.store.values()];
  }

  /**
   * Todos los agregados de TODOS los negocios. Ver `TenantScopedStore`: es la
   * excepción al aislamiento y quien la usa tiene que poder justificarla.
   */
  protected todosLosNegocios(): { tenantId: string; valor: T }[] {
    return this._store.todosLosNegocios();
  }
}
