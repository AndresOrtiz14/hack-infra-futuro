/**
 * LO QUE TODAVÍA APUNTA A UNA FICHA, visto antes de juntarla con otra
 * (revisión del 24-10).
 *
 * Juntar el six-pack con la lata pasa su stock, sus códigos y (en inventario y
 * recetas) todo lo que se mueve. Dos cosas no se pueden pasar solas, porque
 * son precios de ESE six-pack y no de la lata, y no hay dónde ponerlas en una
 * presentación: el precio pactado con un cliente y la promoción. Pasarlas a la
 * lata cambiaría lo que se le cobra a alguien sin que nadie lo decida; dejarlas
 * colgando en la ficha inactiva las haría desaparecer en silencio. Por eso el
 * juntar se frena y dice cuáles son.
 */
export abstract class LoQueApuntaALaFichaPort {
  /** Las promociones vigentes que llevan el producto (sola o en un combo), por nombre. */
  abstract promocionesVigentes(productoId: string): Promise<string[]>;
  /** A cuántos clientes se les cobra un precio pactado de este producto. */
  abstract clientesConPrecioPactado(productoId: string): Promise<number>;
}
