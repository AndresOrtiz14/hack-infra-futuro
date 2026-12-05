import type { TotalesDelPeriodo } from '../api/reportes'
import { clp } from './format'

/**
 * "VENDIDO" ES LO MISMO EN TODAS LAS PANTALLAS (28-11-2026).
 *
 * En la prueba del día completo, "Vendido" decía $40.909 en Reportes y $37.229
 * en el Resumen y Mis ventas, que restan lo devuelto. Mismo nombre, dos cifras:
 * el dueño no sabía a cuál creerle. Ahora Reportes dice lo vendido menos las
 * notas de crédito, con el IVA también después de las notas, y la cifra de antes
 * queda nombrada como lo que es: "antes de devoluciones".
 */
export interface CifrasDeLoVendido {
  /** Lo vendido menos lo devuelto con notas de crédito, sin la garantía de los cascos. */
  vendido: number
  /** Lo devuelto con notas de crédito, sin la garantía de los cascos que se devolvió. */
  devuelto: number
  /**
   * LA GARANTÍA DE LOS CASCOS (#30 de la lista del 29-11): lo que se cobró por
   * "Envase en garantía" menos lo devuelto con notas. No es venta, es dinero
   * que se le debe al cliente cuando traiga el envase: va en su línea aparte.
   */
  enGarantia: number
  /** La línea de abajo: el IVA y, si hubo devoluciones, lo vendido antes de ellas. */
  nota: string
  /** Lo que dejó cada documento, en promedio, ya sin lo devuelto. */
  promedio: number
}

export function cifrasDeLoVendido(t: TotalesDelPeriodo): CifrasDeLoVendido {
  // La garantía del casco no es venta (#30): sale de lo vendido y de lo
  // devuelto. Un servidor de antes no la manda y todo queda como antes.
  const garantia = t.garantiaEnvases ?? 0
  const garantiaDevuelta = t.garantiaDevuelta ?? 0
  const total = t.total - garantia
  const devuelto = t.devuelto - garantiaDevuelta
  const vendido = total - devuelto
  let nota = `IVA ${clp(t.iva)}`
  if (devuelto > 0) {
    // Con un servidor de antes no se sabe el IVA de las notas: se dice de qué es.
    nota =
      t.ivaDevuelto !== undefined
        ? `IVA ${clp(t.iva - t.ivaDevuelto)} · ${clp(total)} antes de devoluciones`
        : `${clp(total)} e IVA ${clp(t.iva)} antes de devoluciones`
  }
  return {
    vendido,
    devuelto,
    enGarantia: garantia - garantiaDevuelta,
    nota,
    promedio: t.documentos > 0 ? Math.round(vendido / t.documentos) : 0,
  }
}
