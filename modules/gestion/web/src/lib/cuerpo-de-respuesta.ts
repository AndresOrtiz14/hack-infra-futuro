/**
 * LO QUE VINO EN UNA RESPUESTA QUE SALIÓ BIEN, LEÍDO SIN REVENTAR.
 *
 * Solo se usa cuando el servidor ya contestó OK: lo que se pidió, se hizo. Si
 * el cuerpo no es JSON, eso no puede convertirse en un error, porque la
 * pantalla lo muestra como "falló" y la persona lo vuelve a intentar.
 *
 * Es exactamente lo que pasaba al anotar que llegó mercadería: el servidor
 * contestaba la palabra `registrado` como texto, `JSON.parse` reventaba con un
 * mensaje en inglés, y la mercadería ya sumada se volvía a sumar (revisión del
 * front, 15-09-2026).
 *
 * Vacío devuelve `undefined` (los 200/201 sin cuerpo). JSON devuelve lo
 * parseado. Cualquier otro texto se devuelve tal cual.
 */
export function cuerpoDeRespuesta<T>(texto: string): T {
  if (!texto) return undefined as T
  try {
    return JSON.parse(texto) as T
  } catch {
    return texto as T
  }
}
