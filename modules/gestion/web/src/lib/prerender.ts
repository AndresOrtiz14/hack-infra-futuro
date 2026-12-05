/**
 * LAS PÁGINAS QUE LLEGAN DIBUJADAS DESDE EL SERVIDOR.
 *
 * En higestio.com, la vitrina, los términos y la privacidad llegan con su HTML
 * completo (`scripts/prerender.mjs`): se leen sin JavaScript, que es como las
 * leen WhatsApp y varios buscadores. El `<div id="root">` trae entonces
 * `data-prerender` con la ruta que se dibujó.
 */

export type ComoArrancar = 'hidratar' | 'dibujar' | 'descartar-y-dibujar'

/**
 * Qué hace `main.tsx` con lo que hay en `#root`.
 *
 * - Sin HTML del servidor (el sistema, el mostrador, los subdominios): se
 *   dibuja desde cero, como siempre.
 * - Con HTML del servidor y sin sesión: se hidrata. React reutiliza lo que ya
 *   está en pantalla, así que nada parpadea ni la animación del inicio vuelve
 *   a empezar.
 * - Con HTML del servidor y con sesión: se tira y se dibuja desde cero. El que
 *   ya es cliente no ve la vitrina (el CSS la tiene escondida desde antes del
 *   primer cuadro, ver `con-sesion` en index.html), ve su Resumen.
 */
export function comoArrancar({ prerenderizada, haySesion }: { prerenderizada: string | undefined; haySesion: boolean }): ComoArrancar {
  if (prerenderizada === undefined) return 'dibujar'
  return haySesion ? 'descartar-y-dibujar' : 'hidratar'
}

/**
 * Si la página que se monta es la misma que llegó dibujada, sin que nadie
 * haya navegado todavía (`indice` es el `idx` que el router guarda en el
 * historial: 0 en la primera página).
 *
 * Sirve para no tocar lo que la persona ya hizo antes de que arrancara el
 * JavaScript: en una página que llegó dibujada se puede bajar desde el primer
 * instante, y llevarla de vuelta arriba al hidratar sería un tirón.
 */
export function esLaPaginaDelServidor(ruta: string, prerenderizada: string | undefined, indice: unknown): boolean {
  return prerenderizada === ruta && (indice ?? 0) === 0
}
