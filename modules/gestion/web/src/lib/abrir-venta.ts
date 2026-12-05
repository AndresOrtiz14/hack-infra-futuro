/**
 * ABRIR UNA VENTA DESDE OTRA PANTALLA: `/ventas?abrir=<id>`.
 *
 * El fiado de un cliente dice "Boleta N° 816" en cada renglón, pero para ver
 * esa boleta había que ir a Mis ventas, elegir el período y buscarla a mano. Con
 * esta dirección Mis ventas abre el detalle de esa venta sola, aunque sea de
 * otro mes y no esté en lo que se ve: la trae por su id.
 */

/** El parámetro de la dirección. */
const PARAMETRO = 'abrir'

/** El enlace a una venta, para ponerlo en cualquier pantalla. */
export function enlaceAVenta(ventaId: string): string {
  return `/ventas?${PARAMETRO}=${encodeURIComponent(ventaId)}`
}

/** La venta que pide la dirección, o `null` si no pide ninguna. */
export function ventaPedida(params: URLSearchParams): string | null {
  const id = params.get(PARAMETRO)?.trim() ?? ''
  return id === '' ? null : id
}

/**
 * La dirección sin el pedido, con el resto de lo que traía. Se limpia apenas
 * se usa: si quedara pegado, cerrar el detalle y recargar lo volvería a abrir.
 */
export function sinElPedido(params: URLSearchParams): URLSearchParams {
  const otros = new URLSearchParams(params)
  otros.delete(PARAMETRO)
  return otros
}
