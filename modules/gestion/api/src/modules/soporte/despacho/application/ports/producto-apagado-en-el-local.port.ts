/**
 * LO QUE NO SE VENDE EN EL LOCAL DEL PEDIDO (revisión del 24-10). El pedido se
 * toma en un local y se entrega con una boleta de ese local: si el producto
 * está apagado ahí, la boleta no va a salir, y es mejor decirlo al tomarlo que
 * con el repartidor en la puerta. Puerto: despacho no depende del inventario.
 */
export abstract class ProductoApagadoEnElLocalPort {
  /** De estos productos, los nombres de los que están apagados en el local activo. */
  abstract apagados(productoIds: readonly string[]): Promise<string[]>;
}
