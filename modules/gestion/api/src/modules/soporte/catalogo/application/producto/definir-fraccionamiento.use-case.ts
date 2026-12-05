import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';

export interface DefinirFraccionamientoInput {
  id: string;
  /** Cómo se llama el bulto con que se compra. `null` lo saca. */
  presentacion: string | null;
  /** Cuántas unidades de venta trae. `null` o <= 0 lo saca. */
  unidadesPorBulto: number | null;
}

/** Declara cómo se compra un producto, cuando se compra distinto de como se vende. */
export class DefinirFraccionamientoUseCase {
  constructor(private readonly productos: ProductoRepository) {}

  async execute(input: DefinirFraccionamientoInput): Promise<void> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(input.id));
    if (producto == null) {
      throw new ProductoNoEncontradoException(input.id);
    }
    producto.definirFraccionamiento({
      presentacion: input.presentacion,
      unidadesPorBulto: input.unidadesPorBulto,
    });
    await this.productos.guardar(producto);
  }
}
