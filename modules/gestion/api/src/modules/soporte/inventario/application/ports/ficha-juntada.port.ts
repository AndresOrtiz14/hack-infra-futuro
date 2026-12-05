/**
 * EN QUÉ FICHA QUEDÓ UN PRODUCTO QUE SE JUNTÓ COMO PRESENTACIÓN DE OTRO.
 *
 * El repositorio de stock ya mueve la base cuando le piden mover una ficha
 * juntada. Este puerto existe para lo que pasa DESPUÉS del movimiento y fuera
 * del candado: el costo. Una compra cargada contra el six-pack viejo tiene que
 * ponderar el costo de la lata, con las unidades de la lata (revisión del
 * 24-10).
 */
export abstract class FichaJuntadaPort {
  /** La base y cuánto de ella trae una de la vieja, o `null` si no se juntó. */
  abstract aLaBase(productoId: string): Promise<{ productoId: string; factor: number } | null>;
}
