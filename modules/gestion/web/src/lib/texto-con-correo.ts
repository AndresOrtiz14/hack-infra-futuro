import { CORREO_DE_SOPORTE } from './soporte'

/** Un pedazo de un texto: o texto corrido, o el correo de ayuda. */
export type TramoDeTexto = { tipo: 'texto'; texto: string } | { tipo: 'correo'; texto: string }

/**
 * PARTE UN TEXTO DONDE APARECE EL CORREO DE AYUDA.
 *
 * Los mensajes de error y los textos largos viajan como texto plano: un
 * `string` no puede llevar un enlace adentro. Pero cuando el texto dice
 * "escríbenos a contacto@higestio.com", la persona tiene que poder tocar la
 * dirección y que se le abra el correo, no copiarla letra por letra. Con esto,
 * la pantalla que lo muestra dibuja el correo como enlace y el resto igual.
 *
 * Busca la dirección exacta y nada más: convertir en enlace cualquier cosa con
 * arroba terminaría mandando a la persona a escribirle a un tercero.
 */
export function tramosConCorreo(texto: string, correo: string = CORREO_DE_SOPORTE): TramoDeTexto[] {
  const tramos: TramoDeTexto[] = []
  let desde = 0
  for (;;) {
    const donde = texto.indexOf(correo, desde)
    if (donde === -1) break
    if (donde > desde) tramos.push({ tipo: 'texto', texto: texto.slice(desde, donde) })
    tramos.push({ tipo: 'correo', texto: correo })
    desde = donde + correo.length
  }
  if (desde < texto.length) tramos.push({ tipo: 'texto', texto: texto.slice(desde) })
  return tramos
}
