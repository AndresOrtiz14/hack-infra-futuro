export interface PackDeProducto {
  nombre: string;
  /** Cuántas unidades lleva el cliente. */
  unidades: number;
  /** Precio del pack completo, en pesos. */
  precio: number;
  /** '19' o '0': el pack hereda el IVA del producto. */
  tasaIva: string;
}

/**
 * El pack de venta de un producto, visto desde ventas.
 *
 * Es un puerto y no una llamada a catálogo por la razón de siempre: ventas no
 * depende de catálogo, depende de un contrato.
 */
export abstract class PackDeProductoPort {
  /** `null` si ese producto no se vende por pack. */
  abstract consultar(productoId: string): Promise<PackDeProducto | null>;
}
