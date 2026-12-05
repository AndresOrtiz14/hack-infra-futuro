import { TenantScopedStore } from '@shared/infrastructure/tenant-scoped-store';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { MovimientoCuenta } from '../../../domain/entities/movimiento-cuenta.entity';
import { MovimientoCuentaRepository } from '../../../domain/repositories/movimiento-cuenta.repository';

/**
 * Doble en memoria del kardex de `Cuenta`. Cada movimiento es inmutable: solo
 * se agrega, nunca se edita.
 *
 * NO extiende `InMemoryRepository` a propósito: heredaba un `guardar` público
 * que dejaba escribir el testigo sin pasar por la sección crítica — justo del
 * lado donde corren los tests unitarios, o sea que la puerta quedaba abierta
 * exactamente donde nadie la miraba. La escritura se llama `agregar` y es de
 * uso interno de `InMemoryCuentaRepository`.
 */
export class InMemoryMovimientoCuentaRepository implements MovimientoCuentaRepository {
  private readonly _store = new TenantScopedStore<MovimientoCuenta>();

  private get store(): Map<string, MovimientoCuenta> {
    return this._store.current();
  }

  /** Uso interno de `InMemoryCuentaRepository.aplicarMovimientoAtomico`. */
  agregar(movimiento: MovimientoCuenta): void {
    this.store.set(movimiento.id.toString(), movimiento);
  }

  async existeConReferencia(referenciaId: string): Promise<boolean> {
    return [...this.store.values()].some((m) => m.referenciaId === referenciaId);
  }

  buscarPorReferencia(referenciaId: string): Promise<MovimientoCuenta | null> {
    return Promise.resolve([...this.store.values()].find((m) => m.referenciaId === referenciaId) ?? null);
  }

  async listarPorCuenta(cuentaId: UniqueEntityId, opciones?: { desde?: Date }): Promise<MovimientoCuenta[]> {
    const desde = opciones?.desde;
    return [...this.store.values()]
      .filter((m) => m.cuentaId.equals(cuentaId))
      .filter((m) => desde === undefined || m.fecha.getTime() >= desde.getTime())
      .sort((a, b) => b.fecha.getTime() - a.fecha.getTime());
  }
}
