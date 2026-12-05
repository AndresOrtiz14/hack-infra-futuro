import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Promocion } from '../entities/promocion.entity';

export abstract class PromocionRepository {
  abstract guardar(promocion: Promocion): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<Promocion | null>;
  abstract listar(): Promise<Promocion[]>;
  /** Saca la promo de la lista para siempre. Ninguna venta la referencia. */
  abstract borrar(id: UniqueEntityId): Promise<void>;
  /** Las que corren HOY para ese producto. Puede haber más de una cargada. */
  abstract vigentesDeProducto(productoId: UniqueEntityId): Promise<Promocion[]>;
  /**
   * TODAS las que corren en ese momento (ahora, si no se dice), con sus
   * combos: los combos no cuelgan de un producto. El momento lo pasa la venta
   * que la caja instalada hizo sin internet y sube después: se juzga con la
   * hora en que se vendió, no con la de la subida.
   */
  abstract vigentes(el?: Date): Promise<Promocion[]>;
}
