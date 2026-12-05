/**
 * LA LISTA VACÍA POR UNA BÚSQUEDA NO ES UN NEGOCIO NUEVO.
 *
 * Con cinco clientes cargados, buscar un nombre que no estaba decía "Todavía
 * no tienes clientes" y ofrecía "Agregar el primer cliente". El almacenero
 * creía que se le habían borrado o que la vecina no estaba, la creaba de nuevo
 * y el fiado quedaba repartido en dos fichas con el mismo nombre.
 *
 * La regla, igual en Productos, Stock, Clientes y Proveedores: si hay algo
 * escrito y la lista tenía registros, el vacío dice "Nada calza con ..." y qué
 * probar, sin el botón de agregar el primero. Si no hay búsqueda, o de verdad
 * no hay nada cargado, cada pantalla dice su propio vacío (`null`).
 */

export type VacioDeLaBusqueda = { titulo: string; pista: string }

/** El título de siempre: lo que la persona escribió, entre comillas. */
export function nadaCalzaCon(busqueda: string): string {
  return `Nada calza con "${busqueda.trim()}".`
}

/**
 * El vacío de una búsqueda sin resultados, o `null` si el vacío es otro.
 * `hayRegistros`: si la lista tenía algo antes de filtrar por lo escrito.
 * `pista`: qué más se puede probar en esa pantalla ("con el RUT", "con el
 * código de barras"), porque cada una busca por cosas distintas.
 */
export function vacioDeLaBusqueda(busqueda: string, hayRegistros: boolean, pista: string): VacioDeLaBusqueda | null {
  if (busqueda.trim() === '' || !hayRegistros) return null
  return { titulo: nadaCalzaCon(busqueda), pista }
}

/** Las pistas de las pantallas que buscan por nombre, RUT o teléfono. */
export const PISTA_CON_RUT = 'Prueba con menos letras o con el RUT.'
