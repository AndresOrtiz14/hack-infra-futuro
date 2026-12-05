/**
 * EL COSTO DEL PRODUCTO, ESCRITO EN SU FICHA.
 *
 * La receta sabe cuánto cuesta el producto (la suma de sus insumos al costo de
 * hoy), pero ese número se quedaba en la pantalla de Recetas: la ficha seguía
 * sin costo, y los reportes de margen, el "qué te deja" de Productos y el valor
 * del stock lo leen de la ficha. Al guardar la receta se escribe ahí: así la
 * panadería sabe cuánto le cuesta el kilo de pan.
 */
export abstract class CostoDelProductoPort {
  abstract fijarCostoPorReceta(productoId: string, costo: number): Promise<void>;
}
