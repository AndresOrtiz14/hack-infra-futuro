/**
 * "LO QUE MÁS SE VENDIÓ" MUESTRA 20, Y ESO HAY QUE DECIRLO.
 *
 * El corte nunca fue el problema: una tabla de 300 filas no se lee, y la
 * pregunta que contesta esa tabla es "qué es lo que más sale". El problema era
 * que no se decía. El almacén que vende 300 cosas veía 20 y se quedaba con que
 * esas eran todas, y el que bajaba el Excel a buscar un producto que no era de
 * los más vendidos no lo encontraba nunca sin entender por qué.
 */

/**
 * El cartel de arriba de la tabla, o `null` cuando no hay nada que aclarar.
 *
 * `total` llega `undefined` desde un servidor que todavía no cuenta los
 * productos distintos: ahí no se inventa un número ni se dice "hay más" sin
 * saber, simplemente no se dice nada y la pantalla queda como estaba.
 */
export function avisoDeCorte(mostrados: number, total?: number): string | null {
  if (total === undefined || total <= mostrados) return null
  return `Mostrando los ${mostrados} que más vendieron, de ${total} productos. El archivo los trae todos.`
}
