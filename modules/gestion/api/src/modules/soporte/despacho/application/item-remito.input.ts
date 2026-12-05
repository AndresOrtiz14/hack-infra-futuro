import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { ItemRemito } from '../domain/entities/item-remito.entity';

export interface ItemRemitoInput {
  /** Referencia opcional al producto del catálogo (el remito admite texto libre). */
  productoId?: string | null;
  descripcion: string;
  cantidad: number;
  /** Precio unitario neto; null deja el ítem sin valorizar. */
  precioUnitario?: number | null;
}

/** Construye un ItemRemito desde primitivos. */
export function itemRemitoDesde(input: ItemRemitoInput): ItemRemito {
  return ItemRemito.crear({
    productoId: input.productoId ? UniqueEntityId.desde(input.productoId) : null,
    descripcion: input.descripcion,
    cantidad: input.cantidad,
    precioUnitario: input.precioUnitario != null ? Money.desdePesos(input.precioUnitario) : null,
  });
}
