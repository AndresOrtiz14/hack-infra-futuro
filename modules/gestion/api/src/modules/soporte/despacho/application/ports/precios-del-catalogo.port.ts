/**
 * EL PRECIO Y EL IVA DE CADA PRODUCTO, vistos desde despacho.
 *
 * El pedido del reparto se toma por teléfono y muchas veces sin precio: el que
 * anota pone "6 bolsas de pan" y nada más. Sin esto, la boleta del reparto
 * salía con esos renglones a $0, y con IVA 19 % para todo aunque el producto
 * fuera exento. El precio y la tasa son del catálogo: despacho los pide por
 * este contrato, sin depender del módulo.
 */
export interface DatosDeVentaDelProducto {
  /**
   * Precio por unidad, IVA incluido, en pesos: el pactado con el cliente si lo
   * hay, si no el escalón mayorista de la cantidad, si no el de lista (la misma
   * regla del mostrador).
   */
  precio: number;
  /** '19' afecto, '0' exento. */
  tasaIva: string;
}

/** A quién y cuánto: lo que decide el precio pactado y el escalón mayorista. */
export interface ParaQuienEsElPrecio {
  clienteId?: string | null;
  /** Cuánto lleva de cada producto en el pedido. Sin dato, una unidad. */
  cantidades?: ReadonlyMap<string, number>;
}

export abstract class PreciosDelCatalogoPort {
  /** Los productos que no existen no vienen en el mapa. */
  abstract datosDe(
    productoIds: string[],
    paraQuien?: ParaQuienEsElPrecio,
  ): Promise<Map<string, DatosDeVentaDelProducto>>;
}

/** Lo que lleva de cada producto, sumando sus renglones. */
export function cantidadesPorProducto(
  items: ReadonlyArray<{ productoId?: string | null; cantidad: number }>,
): Map<string, number> {
  const cantidades = new Map<string, number>();
  for (const item of items) {
    if (!item.productoId) continue;
    cantidades.set(item.productoId, (cantidades.get(item.productoId) ?? 0) + item.cantidad);
  }
  return cantidades;
}
