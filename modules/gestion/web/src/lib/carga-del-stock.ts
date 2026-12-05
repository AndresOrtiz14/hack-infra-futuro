import { conMiles } from './format'

/**
 * QUÉ SE DICE MIENTRAS STOCK CARGA LA PRIMERA VEZ.
 *
 * Con 2.149 productos la primera carga tarda varios segundos, y lo único que
 * se veía era una tabla gris latiendo: el que mira no sabe si la pantalla se
 * colgó o si está trabajando. Se dice en palabras qué está haciendo, y con el
 * número apenas se sabe: la lista de productos suele llegar antes que la de
 * existencias, y "tus 2.149 productos" explica solo por qué demora.
 *
 * @param productos cuántos productos llegaron, o `null` si todavía no llegan.
 */
export function textoMientrasTraeElStock(productos: number | null): string {
  if (productos === null || productos === 0) return 'Trayendo tu stock…'
  if (productos === 1) return 'Trayendo el stock de tu producto…'
  return `Trayendo el stock de tus ${conMiles(String(productos))} productos…`
}
