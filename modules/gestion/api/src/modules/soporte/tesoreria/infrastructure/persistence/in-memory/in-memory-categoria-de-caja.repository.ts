import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CategoriaDeCaja } from '../../../domain/entities/categoria-de-caja.entity';
import { CategoriaDeCajaRepository } from '../../../domain/repositories/categoria-de-caja.repository';

/**
 * Implementación en memoria de `CategoriaDeCajaRepository`. La desvinculación
 * de cuentas al eliminar (contrato del puerto) queda cubierta por el e2e
 * contra Postgres: acá no hay cuentas que desvincular.
 */
export class InMemoryCategoriaDeCajaRepository
  extends InMemoryRepository<CategoriaDeCaja>
  implements CategoriaDeCajaRepository
{
  async listar(): Promise<CategoriaDeCaja[]> {
    return this.todos().sort((a, b) => {
      if (a.predefinida !== b.predefinida) return a.predefinida ? -1 : 1;
      return a.nombre.localeCompare(b.nombre);
    });
  }

  async eliminar(id: UniqueEntityId): Promise<void> {
    this.store.delete(id.toString());
  }
}
