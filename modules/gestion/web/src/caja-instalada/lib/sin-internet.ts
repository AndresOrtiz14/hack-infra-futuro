import type { DocumentoDeLaCaja, MedioDeLaCaja } from './cobro'
import { queHacerConElError, ventasEnPalabras } from './cola'

/**
 * QUÉ SE PUEDE HACER SIN INTERNET Y QUÉ NO (30-10-2026), en un solo lugar y
 * en palabras para el que atiende.
 *
 * Se vende con lo guardado: el catálogo, las promociones y el último estado de
 * la caja. Lo que NO se puede es lo que solo el servidor sabe decidir:
 *
 * - **Fiar**: el cupo del cliente y lo que ya debe están en el servidor; fiar
 *   a ciegas es prestar plata sin mirar el tope que puso el dueño.
 * - **Facturar**: la factura se valida contra los datos del receptor en el
 *   servidor, y una que vuelve rechazada horas después ya no tiene al cliente
 *   adelante para corregirla.
 * - **El descuento con clave de supervisor**: la clave la revisa el servidor.
 * - **Abrir, sacar, poner plata y cerrar la caja**: son movimientos de la
 *   cuenta del cajón que lleva el servidor. Cerrar, además, cuenta lo vendido:
 *   con ventas sin subir, la cuenta saldría corta.
 */

export const AVISO_FIADO_SIN_INTERNET =
  'Sin internet no se puede fiar: el cupo del cliente lo revisa el sistema. Cobra con otro medio o espera la conexión.'
export const AVISO_FACTURA_SIN_INTERNET =
  'Sin internet no se puede facturar: los datos del cliente los revisa el sistema. Haz una boleta o espera la conexión.'

export function avisoDelDescuentoSinInternet(tope: number | null): string {
  return `Sin internet no se puede autorizar un descuento sobre el ${tope ?? 0}%: la clave del administrador la revisa el sistema. Bájalo o espera la conexión.`
}

export const AVISO_CAJA_SIN_INTERNET =
  'Sin internet: esto es lo último que se supo de la caja. Abrir, sacar y poner plata vuelven con la conexión.'
export const AVISO_ABRIR_SIN_INTERNET = 'Sin internet no se puede abrir la caja: el sistema anota con cuánto partes. Vuelve a intentarlo con la conexión.'

/** Lo que no se puede cobrar sin internet, o `null` si se puede. */
export function loQueNoSePuedeSinInternet(cobro: { medio: MedioDeLaCaja; tipoDocumento: DocumentoDeLaCaja }): string | null {
  if (cobro.medio === 'fiado') return AVISO_FIADO_SIN_INTERNET
  if (cobro.tipoDocumento === 'factura') return AVISO_FACTURA_SIN_INTERNET
  return null
}

export type ComoCobrar = { tipo: 'mandar' } | { tipo: 'guardar' } | { tipo: 'no'; aviso: string }

/**
 * AL APRETAR COBRAR: con internet se manda; sin internet se guarda en la cola
 * y la caja sigue, salvo lo que solo el servidor puede decidir.
 *
 * `navigator.onLine` en falso es seguro (no hay red). En verdadero no promete
 * que el servidor conteste: por eso lo que falla al mandar pasa por
 * `trasElErrorAlMandar`.
 */
export function comoCobrar(input: { enLinea: boolean; medio: MedioDeLaCaja; tipoDocumento: DocumentoDeLaCaja }): ComoCobrar {
  if (input.enLinea) return { tipo: 'mandar' }
  const no = loQueNoSePuedeSinInternet(input)
  return no === null ? { tipo: 'guardar' } : { tipo: 'no', aviso: no }
}

/**
 * SE MANDÓ Y NO SALIÓ: ¿a la cola, o se le muestra el error?
 *
 * Si el servidor contestó que no (un 4xx), se muestra: no hizo la venta, y
 * guardarla para subirla después sería guardar un "no" que se repetiría. Si no
 * se supo (sin red, no contestó a tiempo, el servidor caído), la venta va a la
 * cola con la MISMA clave: si alcanzó a quedar hecha, la subida la encuentra y
 * no la duplica. Fiado y factura no van a la cola (ver arriba): se muestra que
 * no hay conexión y la venta queda armada para reintentar.
 */
export function trasElErrorAlMandar(error: unknown, cobro: { medio: MedioDeLaCaja; tipoDocumento: DocumentoDeLaCaja }): 'guardar' | 'mostrar' {
  if (queHacerConElError(error) === 'problema') return 'mostrar'
  return loQueNoSePuedeSinInternet(cobro) === null ? 'guardar' : 'mostrar'
}

export type TonoDeLaConexion = 'ok' | 'alerta' | 'error'

/** LA CABECERA: "Sin internet · 2 ventas por subir", "2 por subir" mientras suben, o "En línea". */
export function textoDeLaConexion(input: {
  enLinea: boolean
  porSubir: number
  conProblema: number
  /** Las que no se pudieron guardar en el computador (disco lleno): van primero y en rojo (C5). */
  sinGuardar?: number
}): { texto: string; tono: TonoDeLaConexion } {
  if ((input.sinGuardar ?? 0) > 0) {
    return { texto: `${ventasEnPalabras(input.sinGuardar ?? 0)} sin guardar · no cierres el programa`, tono: 'error' }
  }
  if (!input.enLinea) {
    return { texto: input.porSubir > 0 ? `Sin internet · ${ventasEnPalabras(input.porSubir)} por subir` : 'Sin internet', tono: 'alerta' }
  }
  if (input.porSubir > 0) return { texto: `${input.porSubir} por subir`, tono: 'alerta' }
  if (input.conProblema > 0) return { texto: `${ventasEnPalabras(input.conProblema)} con problema`, tono: 'error' }
  return { texto: 'En línea', tono: 'ok' }
}

/** EL AVISO DEL HISTORIAL sobre las ventas que esperan, o `null` si no hay ninguna. */
export function avisoDeLasQueEsperan(input: { enLinea: boolean; porSubir: number }): { fuerte: string; resto: string } | null {
  const n = input.porSubir
  if (n === 0) return null
  const una = n === 1
  if (!input.enLinea) {
    return {
      fuerte: `${ventasEnPalabras(n)} ${una ? 'espera' : 'esperan'} internet.`,
      resto: una ? 'Se sube sola apenas vuelva la conexión.' : 'Se suben solas apenas vuelva la conexión.',
    }
  }
  return {
    fuerte: `${ventasEnPalabras(n)} por subir.`,
    resto: una ? 'Se está subiendo.' : 'Se están subiendo.',
  }
}

/**
 * ¿SE PUEDE CERRAR LA CAJA? Exige internet y la cola vacía: el cierre cuenta
 * lo vendido en el turno, y una venta que todavía está en el computador no
 * está en esa cuenta. `null` si se puede.
 */
export function loQueFaltaParaCerrar(input: { enLinea: boolean; porSubir: number; conProblema: number }): string | null {
  if (!input.enLinea) return 'Cerrar la caja necesita internet: el sistema cuenta lo vendido en el turno. Vuelve a intentarlo con la conexión.'
  const n = input.porSubir + input.conProblema
  if (n === 0) return null
  const problema =
    input.conProblema > 0
      ? ` ${input.conProblema === 1 ? 'Una tiene' : `${input.conProblema} tienen`} problema: resuélvelo en el Historial.`
      : ''
  return `${n === 1 ? 'Sube la venta que falta' : `Sube las ${n} ventas`} antes de cerrar.${problema}`
}
