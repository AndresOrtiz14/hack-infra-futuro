import { totalLinea, totalNeto, type LineaVentaResumen } from '../api/ventas'

/**
 * LA GARANTÍA DEL CASCO NO ES VENTA (#30 de la lista del 29-11). El renglón
 * "Envase en garantía" es dinero del cliente que se le devuelve cuando trae el
 * envase: el Resumen lo sacaba como venta. Esto dice cuánto de una venta es
 * garantía, ya sin lo devuelto.
 *
 * La nota de crédito de esa venta se resta primero de la garantía (el cliente
 * que devuelve todo, o que trae el casco, se lleva la garantía): así una venta
 * devuelta entera no queda en negativo y la que solo devolvió el casco no
 * resta dos veces.
 */
export function garantiaDeLaVenta(v: { lineas?: readonly LineaVentaResumen[]; acreditado?: number }): number {
  const garantia = (v.lineas ?? []).filter((l) => l.garantiaEnvase).reduce((s, l) => s + totalLinea(l), 0)
  return Math.max(0, garantia - (v.acreditado ?? 0))
}

/** Lo que la venta dejó de verdad, sin lo devuelto y sin la garantía de los cascos. */
export function vendidoSinGarantia(v: {
  totales: { total: number }
  acreditado?: number
  lineas?: readonly LineaVentaResumen[]
}): number {
  return totalNeto(v) - garantiaDeLaVenta(v)
}
