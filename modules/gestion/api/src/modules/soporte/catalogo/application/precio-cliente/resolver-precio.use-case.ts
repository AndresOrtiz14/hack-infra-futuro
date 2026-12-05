import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { PrecioClienteRepository } from '../../domain/repositories/precio-cliente.repository';
import { ProductoNoEncontradoException } from '../../catalogo.exceptions';

export interface ResolverPrecioInput {
  productoId: string;
  /** Si viene y hay precio especial, se usa ese; si no, el de lista. */
  clienteId?: string | null;
  /** Cuántas unidades lleva: es lo que decide el escalón mayorista. */
  cantidad?: number | null;
}

export interface PrecioResueltoDTO {
  productoId: string;
  precio: number;
  /** true si proviene de un precio especial por cliente. */
  especial: boolean;
  /** Desde qué cantidad viene el precio, si lo puso un escalón mayorista. */
  escalonDesde?: number | null;
}

/**
 * Precio efectivo de un producto: el especial del cliente si existe, si no el
 * escalón mayorista que alcanza la cantidad, y si no el de lista.
 *
 * EL PRECIO DEL CLIENTE GANA SOBRE EL ESCALÓN, a propósito: es un acuerdo con
 * esa persona en particular, y el que lo pactó lo pactó sabiendo cuánto compra.
 * Dejar que la lista general lo pise convertiría una negociación en un accidente.
 *
 * Lo consume el módulo de ventas al armar una línea.
 */
export class ResolverPrecioUseCase {
  constructor(
    private readonly productos: ProductoRepository,
    private readonly precios: PrecioClienteRepository,
  ) {}

  async execute(input: ResolverPrecioInput): Promise<PrecioResueltoDTO> {
    const productoId = UniqueEntityId.desde(input.productoId);
    if (input.clienteId) {
      const especial = await this.precios.precioPara(productoId, UniqueEntityId.desde(input.clienteId));
      if (especial != null) {
        return {
          productoId: input.productoId,
          precio: especial.precio.pesos,
          especial: true,
          escalonDesde: null,
        };
      }
    }
    const producto = await this.productos.buscarPorId(productoId);
    if (producto == null) {
      throw new ProductoNoEncontradoException(input.productoId);
    }
    const cantidad = input.cantidad ?? 1;
    const escalon = producto.precioPorCantidad(cantidad);
    if (escalon !== null) {
      const desde = producto.escalonesDePrecio
        .filter((e) => cantidad >= e.desde)
        .reduce((mayor, e) => Math.max(mayor, e.desde), 0);
      return {
        productoId: input.productoId,
        precio: escalon.pesos,
        especial: false,
        escalonDesde: desde,
      };
    }
    return {
      productoId: input.productoId,
      precio: producto.precio.pesos,
      especial: false,
      escalonDesde: null,
    };
  }
}
