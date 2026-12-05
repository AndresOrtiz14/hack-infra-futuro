/**
 * QUE LA UNIDAD NO QUEDE SOLA EN OTRA LÍNEA.
 *
 * En los azulejos del mostrador el nombre tiene dos líneas, y el corte caía
 * justo entre el número y su unidad: "Galletas de vino 150" arriba y una "g"
 * sola abajo, o "Detergente líquido 3" y "L". Se lee como un error y obliga a
 * mirar dos veces qué producto es.
 *
 * El arreglo es tipográfico y no toca el nombre guardado: entre el número y la
 * unidad va un espacio que no se corta, así el navegador parte la línea antes
 * del número.
 */
const ESPACIO_QUE_NO_CORTA = '\u00A0'
const UNIDADES = ['kg', 'g', 'gr', 'grs', 'mg', 'l', 'lt', 'lts', 'ml', 'cc', 'cm', 'mm', 'm', 'un', 'unid', 'unidades', 'rollos', 'bolsitas', 'sobres', 'oz', 'lb', 'w']

const NUMERO_Y_UNIDAD = new RegExp(`(\\d+(?:[.,]\\d+)?)\\s+(${UNIDADES.join('|')})(?=$|[\\s,.;)])`, 'giu')

export function nombreSinCortes(nombre: string): string {
  return nombre.replace(NUMERO_Y_UNIDAD, `$1${ESPACIO_QUE_NO_CORTA}$2`)
}

const FORMATO_AL_FINAL = new RegExp(`^(.*\\S)\\s+(\\d+(?:[.,]\\d+)?\\s*(?:${UNIDADES.join('|')}))\\.?$`, 'iu')

/**
 * EL FORMATO NO SE CORTA. En el azulejo el nombre tiene líneas contadas, y lo
 * que se perdía era justo lo último: "Fideos spaghetti…" sin el 400 g, que es
 * lo que distingue un paquete del otro. El formato del final ("400 g", "1,5 L")
 * se separa para mostrarlo aparte, siempre a la vista; el resto es el nombre.
 * Si el formato no está al final, el nombre queda entero.
 */
export function nombreYFormato(nombre: string): { nombre: string; formato: string | null } {
  const m = nombre.trim().match(FORMATO_AL_FINAL)
  if (!m) return { nombre, formato: null }
  return { nombre: m[1], formato: nombreSinCortes(m[2].replace(/(\d)(\p{L})/u, '$1 $2')) }
}
