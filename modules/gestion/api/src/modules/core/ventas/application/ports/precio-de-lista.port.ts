/** Un renglón con producto, visto para compararlo con el catálogo. */
export interface RenglonParaComparar {
  productoId: string;
  cantidad: number;
}

/**
 * EL PRECIO QUE LE CORRESPONDE A UN RENGLÓN SEGÚN EL CATÁLOGO (24-10-2026).
 *
 * Existe para que el servidor no le crea el precio a la pantalla: mandando por
 * la API un precio más bajo que el de lista y sin descuento, la rebaja pasaba
 * sin que nadie revisara el tope. Es un puerto por la razón de siempre: ventas
 * no depende de catálogo, depende de un contrato.
 */
export abstract class PrecioDeListaPort {
  /**
   * Por cada renglón, el MENOR precio por unidad (IVA incluido, puede traer
   * decimales) que el negocio cobra de verdad por eso: el de lista, el pactado
   * con ese cliente, el del escalón por cantidad, o el de una presentación
   * cuando el renglón son presentaciones enteras (el six-pack de $5.990 son
   * $998,33 la lata). `null` si no se sabe (el producto no está).
   *
   * Con `vigenteDesde`, entran también todos los precios de lista que rigieron
   * desde esa hora hasta hoy (el historial de precios), y vale el más bajo:
   * sirve para la venta que la caja hizo sin internet con una lista bajada
   * antes de un cambio de precio, aunque la venta sea posterior al cambio.
   */
  abstract preciosDeReferencia(
    renglones: ReadonlyArray<RenglonParaComparar>,
    clienteId: string | null,
    vigenteDesde?: Date,
  ): Promise<Array<number | null>>;
}
