import { LineaVenta } from '../../domain/entities/linea-venta.entity';
import { NotaCreditoConOtroIvaException } from '../../ventas.exceptions';

/**
 * LA NOTA DE CRÉDITO DEVUELVE CON EL IVA DE LA VENTA (auditoría del front
 * 12-11-2026, S43).
 *
 * La tasa de cada renglón de la nota venía de la pantalla y no se comparaba
 * con la venta original: una venta exenta de $5.000 con una nota por todo, a
 * 19 %, restaba $798 de IVA en el libro de ventas sin que la venta lo hubiera
 * cobrado nunca.
 *
 * Cada renglón de la nota tiene que devolver a una tasa que la venta usó para
 * ese mismo producto; si el producto no está en la venta (un renglón libre),
 * a una tasa que la venta usó en alguno de sus renglones. El casco cuenta como
 * exento, que es como va ante el SII.
 */
export function revisarElIvaDeLaNota(
  renglonesDeLaNota: ReadonlyArray<LineaVenta>,
  renglonesDeLaVenta: ReadonlyArray<LineaVenta>,
): void {
  for (const renglon of renglonesDeLaNota) {
    const producto = renglon.productoId?.toString() ?? null;
    const delMismoProducto = renglonesDeLaVenta.filter((l) => (l.productoId?.toString() ?? null) === producto);
    const comparables = delMismoProducto.length > 0 ? delMismoProducto : renglonesDeLaVenta;
    if (!comparables.some((l) => llevaIva(l) === llevaIva(renglon))) {
      throw new NotaCreditoConOtroIvaException(renglon.descripcion, llevaIva(renglon));
    }
  }
}

function llevaIva(linea: LineaVenta): boolean {
  return !linea.esExento() && !linea.esGarantiaDeEnvase();
}
