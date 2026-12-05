import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CategoriaGasto } from '../entities/categoria-gasto.entity';

/**
 * Puerto de persistencia del agregado CategoriaGasto. La implementación
 * (infrastructure) respalda con constraint única por tenant la unicidad de
 * nombre (RN-17); `existeNombre` es el soporte que el caso de uso consulta
 * antes de crear/renombrar, ya que es una invariante ENTRE agregados.
 */
export abstract class CategoriaGastoRepository {
  abstract guardar(categoria: CategoriaGasto): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<CategoriaGasto | null>;
  abstract listarActivas(): Promise<CategoriaGasto[]>;
  /** RN-17: soporte de la unicidad de nombre por tenant (se valida en el caso de uso). */
  abstract existeNombre(nombre: string): Promise<boolean>;
}
