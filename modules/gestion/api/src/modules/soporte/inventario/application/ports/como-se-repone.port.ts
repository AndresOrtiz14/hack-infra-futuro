/**
 * Cómo se repone un producto, visto desde inventario.
 *
 * Existe para hacer valer la regla del inventario en la puerta de al lado:
 *
 *   Un producto O lleva su propio stock, O se explota por receta.
 *   Nunca las dos, nunca ninguna.
 *
 * El evento `producto.como-se-repone-cambio` alcanza para mantener la ficha en
 * su lugar cuando el flag cambia, pero no para impedir que alguien le abra una
 * ficha a mano a un plato con `POST /inventario/stock`, que es exactamente el
 * mismo agujero por otro camino.
 *
 * Es un puerto y no una llamada a catálogo por la razón de siempre: inventario
 * no depende de catálogo, depende de un contrato.
 */
export abstract class ComoSeReponePort {
  /**
   * `true` si el producto lo arma la cocina, así que no lleva existencias
   * propias. Un producto que no existe responde `false`: quién decide qué hacer
   * con un id inventado es el caso de uso, con su propio error.
   */
  abstract loArmaLaCocina(productoId: string): Promise<boolean>;

  /**
   * El "avisar cuando queden" que se puso en la ficha del producto. Es con lo
   * que nace la ficha de stock de cada local, para que Stock y "Para reponer"
   * digan lo mismo que la ficha del producto. 0 si no tiene.
   */
  abstract minimoParaAvisar(productoId: string): Promise<number>;
}
