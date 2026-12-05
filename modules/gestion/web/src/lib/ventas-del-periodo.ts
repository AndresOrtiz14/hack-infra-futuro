import type { Venta } from '../api/ventas'

/**
 * LAS VENTAS DEL PERÍODO QUE SE ESTÁ MIRANDO, o nada mientras llegan (03-11-2026).
 *
 * El Resumen pide las ventas de la ventana del selector (Semana, Mes, Semestre,
 * Año). Al cambiarlo, vaciar los datos mandaba la pantalla entera a "Cargando"
 * y volvía, como si se hubiera reiniciado. Ahora lo de antes se queda mientras
 * llega lo nuevo (`mantenerAlCambiar` en `useFetch`).
 *
 * Eso sirve para lo que no depende del selector (hoy, el mes, las últimas
 * ventas): toda ventana que se pide incluye el mes en curso. Pero el gráfico,
 * su total y Lo más vendido no se pueden dibujar con las ventas de otra
 * ventana: el Año con las de la semana diría que el resto del año no se vendió
 * nada. Por eso cada respuesta viaja con el período que la pidió, y esto dice
 * si ya son las del período elegido.
 */
export interface VentasDelPeriodo<P extends string = string> {
  periodo: P
  ventas: Venta[]
}

/** Las ventas para lo que depende del período, o `null` si todavía son las de otro. */
export function ventasDelPeriodoElegido<P extends string>(datos: VentasDelPeriodo<P> | null, periodo: P): Venta[] | null {
  return datos !== null && datos.periodo === periodo ? datos.ventas : null
}
