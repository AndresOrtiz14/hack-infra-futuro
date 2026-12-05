import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';

export interface DefinirPackInput {
  id: string;
  /** Cuántas unidades lleva el cliente. `null` saca el pack. */
  unidades: number | null;
  /** Precio del pack completo. `null` saca el pack. */
  precio: number | null;
}

/** Define cómo se vende este producto por pack, además de por unidad. */
export class DefinirPackUseCase {
  constructor(private readonly productos: ProductoRepository) {}

  async execute(input: DefinirPackInput): Promise<void> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(input.id));
    if (producto == null) {
      throw new ProductoNoEncontradoException(input.id);
    }
    producto.definirPack(
      input.unidades,
      input.precio === null ? null : Money.desdePesos(input.precio),
    );
    await this.productos.guardar(producto);
  }
}
