/**
 * LO QUE NO SE VENDE EN ESTE LOCAL (revisión del 24-10): el producto que el
 * dueño apagó en la ficha para un local. La pantalla ya no lo mostraba, pero
 * el servidor aceptaba venderlo. Es un puerto por la regla de siempre: ventas
 * no depende del inventario, donde vive la marca.
 */
export abstract class ProductoApagadoEnElLocalPort {
  /** De estos productos, los nombres de los que están apagados en el local de la venta. */
  abstract apagados(productoIds: readonly string[]): Promise<string[]>;
}
