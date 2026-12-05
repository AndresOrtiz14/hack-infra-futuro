import { nombreDelDocumento } from './estado-venta'
import { buscaPorNumero } from './numero-de-documento'
import { documentoDeOrigen, type VentaNombrable } from './notas'

/**
 * SOBRE QUÉ VENTA VA LA NOTA, DICHO EN PALABRAS.
 *
 * Una boleta que el SII todavía no numeró se mostraba "Boleta sin folio · ref.
 * 1": "folio" y "ref." son palabras del sistema, y el comerciante no sabía si
 * el 1 era la boleta, la venta o qué. Ahora dice "Boleta de la venta 1, sin
 * número del SII": el 1 es el número de la venta, el mismo con que se la
 * encuentra en Mis ventas.
 *
 * Las que sí tienen número quedan igual que antes ("Boleta N° 816"), porque
 * ese es el número que trae el cliente en el papel. Vacío cuando la venta no
 * está entre las traídas: la pantalla no inventa un nombre.
 */
export function origenEnPalabras(comprobanteId: unknown, ventas: VentaNombrable[]): string {
  if (typeof comprobanteId !== 'string') return ''
  const venta = ventas.find((v) => v.id === comprobanteId)
  if (venta === undefined) return ''
  const sinNumeroDelSii =
    venta.tipoDocumento !== 'ticket' &&
    venta.folioAsignado == null &&
    venta.folio == null &&
    venta.correlativo != null
  if (sinNumeroDelSii) {
    return `${nombreDelDocumento(venta.tipoDocumento)} de la venta ${venta.correlativo}, sin número del SII`
  }
  return documentoDeOrigen(comprobanteId, ventas)
}

/**
 * DE LA MÁS NUEVA A LA MÁS VIEJA.
 *
 * El que viene a devolver algo compró hoy o esta semana: su venta tiene que
 * estar arriba, no perdida entre trescientas. Sin fecha van al final; a igual
 * fecha, la de número más alto primero.
 */
export function deLaMasNueva<V extends VentaNombrable>(ventas: readonly V[]): V[] {
  const cuando = (v: V) => (v.fecha ? Date.parse(v.fecha) : Number.NEGATIVE_INFINITY)
  return [...ventas].sort((a, b) => {
    const porFecha = cuando(b) - cuando(a)
    if (porFecha !== 0 && !Number.isNaN(porFecha)) return porFecha
    return (b.correlativo ?? 0) - (a.correlativo ?? 0)
  })
}

/**
 * ¿Lo escrito calza con esta venta? Por su número (el del papel o el de la
 * venta, igual que en Mis ventas) o por el monto: "lo que pagó fueron 4.500"
 * es lo primero que recuerda el cliente.
 */
export function calzaConLaVenta(venta: VentaNombrable, texto: string): boolean {
  const buscado = texto.trim()
  if (buscado === '') return true
  if (buscaPorNumero(venta, buscado)) return true
  const soloCifras = buscado.replace(/[$.\s]/g, '')
  if (!/^\d+$/.test(soloCifras)) return false
  return String(Math.round(venta.totales?.total ?? 0)).includes(soloCifras)
}

export interface VentasQueCalzan<V> {
  /** Lo que muestra el desplegable: las que calzan, con la elegida siempre adentro. */
  opciones: V[]
  /** Cuántas calzan con lo escrito (sin contar la elegida si se agregó igual). */
  calzan: number
  /** La única que calza, para elegirla sola; null si son varias o ninguna. */
  unica: V | null
}

/**
 * LAS VENTAS DEL DESPLEGABLE, FILTRADAS POR LO QUE SE ESCRIBIÓ.
 *
 * La elegida queda siempre en la lista (arriba, si no calza): si se cayera, el
 * desplegable mostraría otra venta que la que de verdad está elegida, y la nota
 * se haría sobre la que no se ve.
 */
export function ventasQueCalzan<V extends VentaNombrable>(
  ventas: readonly V[],
  texto: string,
  elegidaId?: string,
): VentasQueCalzan<V> {
  const ordenadas = deLaMasNueva(ventas)
  if (texto.trim() === '') return { opciones: ordenadas, calzan: ordenadas.length, unica: null }
  const calzan = ordenadas.filter((v) => calzaConLaVenta(v, texto))
  const unica = calzan.length === 1 ? calzan[0] : null
  const elegida = elegidaId ? ordenadas.find((v) => v.id === elegidaId) : undefined
  const opciones = elegida !== undefined && !calzan.includes(elegida) ? [elegida, ...calzan] : calzan
  return { opciones, calzan: calzan.length, unica }
}
