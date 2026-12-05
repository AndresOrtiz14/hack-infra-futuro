import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { PrecioClienteRepository } from '../../domain/repositories/precio-cliente.repository';
import { ProductoRepository } from '../../domain/repositories/producto.repository';

export interface PrecioEspecial {
  productoId: string;
  nombre: string;
  /** El de lista, para poder comparar. */
  precioLista: number;
  /** Lo que paga ESTE cliente. */
  precio: number;
  /** Cuánto menos (o más) que la lista. Negativo = le sale más caro. */
  diferencia: number;
}

/**
 * QUÉ PRECIO LE HAGO A ESTE CLIENTE.
 *
 * Fijar y quitar precios especiales ya se podía por la API, pero no había forma
 * de VERLOS: el que se los puso no tenía cómo acordarse de a quién le hizo qué
 * precio, y en una distribuidora eso es media negociación. La lista trae el
 * precio de lista al lado para que la comparación no haya que hacerla de
 * memoria.
 */
export class ListarPreciosDeClienteUseCase {
  constructor(
    private readonly precios: PrecioClienteRepository,
    private readonly productos: ProductoRepository,
  ) {}

  async execute(clienteId: string): Promise<PrecioEspecial[]> {
    const especiales = await this.precios.listarDeCliente(UniqueEntityId.desde(clienteId));
    if (especiales.length === 0) return [];

    const catalogo = new Map(
      (await this.productos.listarTodos()).map((p) => [p.id.toString(), p]),
    );
    return especiales
      .map((especial) => {
        const productoId = especial.productoId.toString();
        const producto = catalogo.get(productoId);
        const precioLista = producto?.precio.pesos ?? 0;
        return {
          productoId,
          nombre: producto?.nombre ?? 'Producto dado de baja',
          precioLista,
          precio: especial.precio.pesos,
          diferencia: precioLista - especial.precio.pesos,
        };
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }
}
