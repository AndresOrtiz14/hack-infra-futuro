import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Gasto } from '../entities/gasto.entity';

/**
 * Puerto de persistencia del agregado Gasto. La implementación (infrastructure)
 * aísla por tenant. `listarPorCategoria` alimenta los reportes de gasto por
 * rubro; el filtrado por período/estado se resuelve en la capa de aplicación
 * sobre estos resultados o con finders que se agreguen cuando se necesiten.
 */
/** Un rango de días, 'AAAA-MM-DD' inclusive en las dos puntas. Sin puntas, todo. */
export interface PeriodoDeGastos {
  desde?: string;
  hasta?: string;
}

export abstract class GastoRepository {
  abstract guardar(gasto: Gasto): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<Gasto | null>;
  abstract listarPorCategoria(categoriaId: UniqueEntityId): Promise<Gasto[]>;
  /**
   * Los gastos del tenant que se ven desde la sesión (el tablero de gastos del
   * front). Parado en un local: los de ese local y los generales del negocio.
   * En "Todos los locales": todos. Mismo recorte en `listarPorCategoria`.
   */
  abstract listarTodos(periodo?: PeriodoDeGastos): Promise<Gasto[]>;
}
