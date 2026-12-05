/**
 * Quién de estos productos alguna vez se PRODUJO por tandas.
 *
 * Existe para poder distinguir los dos negocios que cargan una receta sobre un
 * producto que lleva su propio stock:
 *
 * - La PANADERÍA, que amasa a las cinco de la mañana, registra la horneada y
 *   ahí gasta la harina. Está bien configurada y no hay nada que preguntarle.
 * - El RESTAURANT que se equivocó: cargó la receta de un plato que la cocina
 *   arma al momento, pero lo dejó con ficha de stock. Ese producto no descuenta
 *   nada al venderse y su ficha se hunde en negativo sin querer decir nada.
 *
 * Desde afuera los dos se ven igual, así que el sistema NO adivina: pregunta.
 * Este puerto es el que arma la lista de a quiénes hay que preguntarles.
 *
 * Es un puerto y no una llamada al inventario por la razón de siempre: recetas
 * no depende del inventario, depende de un contrato.
 */
export abstract class HistorialDeProduccionPort {
  /** De los ids pedidos, los que tienen al menos una producción registrada. */
  abstract losQueYaProdujeron(productoIds: string[]): Promise<Set<string>>;
}
