/**
 * LO QUE ESTÁ EN PANTALLA SE PONE AL DÍA SOLO.
 *
 * El mostrador abre a la mañana y cierra a la noche con la misma pantalla. Lo
 * que cambia en otro equipo (un precio, una promo, la caja que se cerró en el
 * notebook) no llegaba hasta que alguien recargaba, y mientras tanto se cobraba
 * con datos viejos.
 *
 * Se vuelve a preguntar en tres momentos: al volver a la pestaña, al recuperar
 * la conexión y cada pocos minutos. Sin martillar al servidor: con la pestaña
 * escondida o sin conexión no se pregunta nada (al volver se pregunta una vez),
 * y dos motivos seguidos no hacen dos consultas.
 */

/** Cada cuánto se pregunta con la pantalla a la vista. */
export const REFRESCO_CADA_MS = 3 * 60_000

/**
 * Lo mínimo entre dos preguntas. Cambiar de pestaña para mirar algo y volver es
 * de todo el día en el mostrador: sin este piso, cada vuelta era una consulta.
 */
export const REFRESCO_MINIMO_MS = 30_000

export type MotivoDeRefresco = 'reloj' | 'volvio' | 'conexion'

export interface EstadoDeLaPantalla {
  motivo: MotivoDeRefresco
  /** `document.visibilityState === 'visible'`. */
  visible: boolean
  /** `navigator.onLine`. */
  enLinea: boolean
  /** Cuándo se preguntó por última vez (o cuándo se montó la pantalla). */
  ultimoMs: number
  ahoraMs: number
  minimoMs?: number
}

/** ¿Toca volver a preguntar ahora? */
export function tocaRefrescar({
  visible,
  enLinea,
  ultimoMs,
  ahoraMs,
  minimoMs = REFRESCO_MINIMO_MS,
}: EstadoDeLaPantalla): boolean {
  // Escondida nadie la mira, y sin conexión la pregunta va a fallar: al volver
  // (a la pestaña o a la red) llega su propio motivo y ahí se pregunta.
  if (!visible || !enLinea) return false
  return ahoraMs - ultimoMs >= minimoMs
}
