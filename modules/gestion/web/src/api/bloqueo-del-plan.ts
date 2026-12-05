/**
 * CUANDO EL BACKEND DICE QUE EL NEGOCIO NO PUEDE ESCRIBIR.
 *
 * Desde el PRD del onboarding (O2-RF3), un negocio con la prueba vencida o
 * suspendido puede mirar todo pero no escribir: toda escritura responde HTTP
 * 402 con uno de estos dos códigos. Antes de esto, ese rechazo llegaba a la
 * pantalla como un error cualquiera ("No se pudo hacer (error 402)") y el
 * comerciante no tenía cómo saber que lo que faltaba era activar el plan.
 *
 * Este archivo no importa nada a propósito: lo usa `client.ts`, por donde pasan
 * todos los pedidos, y cualquier dependencia de acá volvería circular esa
 * importación.
 */

export const NEGOCIO_SIN_PLAN_VIGENTE = 'NEGOCIO_SIN_PLAN_VIGENTE'
export const NEGOCIO_SUSPENDIDO = 'NEGOCIO_SUSPENDIDO'
/**
 * Pagó, no renovó y lleva 15 días o más (02-11-2026): sigue vendiendo,
 * emitiendo y cobrando hasta el día 30, pero lo demás espera el pago.
 */
export const NEGOCIO_EN_PAUSA = 'NEGOCIO_EN_PAUSA'

export type CodigoDeBloqueo = typeof NEGOCIO_SIN_PLAN_VIGENTE | typeof NEGOCIO_SUSPENDIDO | typeof NEGOCIO_EN_PAUSA

/** Lo que se le dice a la persona cuando lo que intentó hacer chocó con el plan. */
export const MENSAJE_DE_BLOQUEO: Record<CodigoDeBloqueo, string> = {
  NEGOCIO_SIN_PLAN_VIGENTE:
    'Tu negocio quedó en modo consulta: puedes mirar y bajar todo, pero para vender o hacer cambios hay que activar un plan.',
  NEGOCIO_SUSPENDIDO:
    'Tu negocio está suspendido: puedes mirar y bajar todo, pero no vender ni hacer cambios.',
  NEGOCIO_EN_PAUSA:
    'Tu plan está pendiente de pago: por ahora puedes vender, emitir y cobrar, pero esto espera a que lo renueves.',
}

/**
 * ¿Esta respuesta es un bloqueo por el plan? Devuelve el código, o `null`.
 *
 * Mira el STATUS antes que el código: en este sistema el 402 solo lo usa este
 * guard. Si llega un 402 con un código que no conocemos (el backend lo
 * renombró, o llegó sin cuerpo), se trata como "sin plan vigente", que es lo
 * que la persona tiene que resolver igual. Al revés no: un código de bloqueo
 * con otro status no es este caso y no se inventa.
 */
export function codigoDeBloqueo(status: number, codigo: string | null | undefined): CodigoDeBloqueo | null {
  if (status !== 402) return null
  if (codigo === NEGOCIO_SUSPENDIDO || codigo === NEGOCIO_EN_PAUSA) return codigo
  return NEGOCIO_SIN_PLAN_VIGENTE
}

/** El error que recibe la pantalla. Se distingue con `instanceof`, y trae el código. */
export class PlanNoVigenteError extends Error {
  readonly codigo: CodigoDeBloqueo
  readonly status = 402
  constructor(codigo: CodigoDeBloqueo) {
    super(MENSAJE_DE_BLOQUEO[codigo])
    this.name = 'PlanNoVigenteError'
    this.codigo = codigo
  }
}

type Oyente = (codigo: CodigoDeBloqueo) => void
let oyentes: Oyente[] = []

/**
 * Avisa que llegó un bloqueo. Lo escuchan el aviso de arriba de la pantalla,
 * que vuelve a preguntar por el plan, y el aviso que lleva a Configuración.
 */
export function avisarBloqueo(codigo: CodigoDeBloqueo): void {
  for (const oyente of oyentes) oyente(codigo)
}

/** Se suscribe a los bloqueos. Devuelve la función para desuscribirse. */
export function alBloquearse(oyente: Oyente): () => void {
  oyentes.push(oyente)
  return () => {
    oyentes = oyentes.filter((o) => o !== oyente)
  }
}
