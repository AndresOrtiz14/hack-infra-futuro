import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';

export interface DefinirUnidadAlternativaInput {
  id: string;
  /** Cómo se llama la otra forma de venderlo ("unidad"). `null` la saca. */
  unidad: string | null;
  /** Lo que se cobra por una. `null` la saca. */
  precio: number | null;
  /** Cuánto de la unidad base entra en una (una palta = 0,25 kg). `null` la saca. */
  equivalencia: number | null;
}

/**
 * Define la segunda forma de vender el mismo producto.
 *
 * Existe para la verdulería: la palta se vende por kilo y de a una, y cargarla
 * dos veces en el catálogo parte el stock en dos fichas que nunca cuadran.
 */
export class DefinirUnidadAlternativaUseCase {
  constructor(private readonly productos: ProductoRepository) {}

  async execute(input: DefinirUnidadAlternativaInput): Promise<void> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(input.id));
    if (producto == null) {
      throw new ProductoNoEncontradoException(input.id);
    }
    producto.definirUnidadAlternativa(
      input.unidad,
      input.precio === null ? null : Money.desdePesos(input.precio),
      input.equivalencia,
    );
    await this.productos.guardar(producto);
  }
}
