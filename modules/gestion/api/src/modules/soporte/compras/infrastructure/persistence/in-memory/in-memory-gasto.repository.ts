import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { Gasto } from '../../../domain/entities/gasto.entity';
import { GastoRepository, PeriodoDeGastos } from '../../../domain/repositories/gasto.repository';

/**
 * Implementación en memoria de `GastoRepository`. `guardar`/`buscarPorId`
 * heredados (upsert por id, tenant-aware); agrega el finder por categoría.
 */
export class InMemoryGastoRepository
  extends InMemoryRepository<Gasto>
  implements GastoRepository
{
  listarTodos(periodo: PeriodoDeGastos = {}): Promise<Gasto[]> {
    return Promise.resolve(
      this.todos().filter((g) => (!periodo.desde || g.dia >= periodo.desde) && (!periodo.hasta || g.dia <= periodo.hasta)),
    );
  }

  async listarPorCategoria(categoriaId: UniqueEntityId): Promise<Gasto[]> {
    return this.todos().filter((g) => g.categoriaId.equals(categoriaId));
  }
}
