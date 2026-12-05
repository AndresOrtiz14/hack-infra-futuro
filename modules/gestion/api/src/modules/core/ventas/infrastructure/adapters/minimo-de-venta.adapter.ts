import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import { MinimoDeVentaPort, ResultadoMinimo } from '../../application/ports/minimo-de-venta.port';

/** Cumple `MinimoDeVentaPort` con el catálogo. */
@Injectable()
export class MinimoDeVentaAdapter implements MinimoDeVentaPort {
  constructor(private readonly productos: ProductoRepository) {}

  async verificar(
    lineas: Array<{ productoId: string | null; cantidad: number }>,
  ): Promise<ResultadoMinimo> {
    // Las cantidades del MISMO producto se suman antes de comparar: dos
    // renglones de 3 son 6, y frenar eso sería frenar una venta que sí llega al
    // mínimo por una manera de tipearla.
    const porProducto = new Map<string, number>();
    for (const linea of lineas) {
      if (linea.productoId === null) continue;
      porProducto.set(linea.productoId, (porProducto.get(linea.productoId) ?? 0) + linea.cantidad);
    }

    for (const [productoId, cantidad] of porProducto) {
      const producto = await this.productos.buscarPorId(UniqueEntityId.desde(productoId));
      if (producto === null || producto.minimoDeVenta === null) continue;
      if (cantidad < producto.minimoDeVenta) {
        return {
          permitido: false,
          mensaje:
            `${producto.nombre} se vende de a ${producto.minimoDeVenta} como mínimo ` +
            `y esta venta lleva ${cantidad}.`,
        };
      }
    }
    return { permitido: true, mensaje: '' };
  }
}
