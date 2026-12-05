/**
 * LAS PRESENTACIONES DE CADA PRODUCTO, vistas desde compras.
 *
 * Existe para rechazar una línea de compra que dice venir en una presentación
 * que el producto ya no tiene (la caja de 24 que alguien sacó de la ficha
 * mientras la factura se cargaba). Sin esto, inventario no encontraba la caja y
 * la cantidad entraba en unidades sueltas: diez cajas eran diez latas, y el
 * costo de la lata quedaba 24 veces el verdadero (revisión del 24-10).
 *
 * Es un puerto por la regla de siempre: compras no depende del catálogo.
 */
export abstract class PresentacionesParaComprasPort {
  /**
   * El nombre y los ids de las presentaciones de cada producto pedido. El que
   * no existe no viene en el mapa.
   */
  abstract presentacionesDe(
    productoIds: readonly string[],
  ): Promise<Map<string, { nombre: string; presentaciones: string[] }>>;
}
