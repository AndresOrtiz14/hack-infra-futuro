/**
 * LAS VISTAS DE CADA GRÁFICO DEL RESUMEN (pedido del 04-11-2026).
 *
 * Cada gráfico se puede ver de más de una forma, pero LA PRIMERA DE CADA LISTA
 * ES LA DE SIEMPRE: con esa parte el Resumen cada vez que se abre, y lo que se
 * elige no se guarda. Las otras son para mirar un rato y volver.
 *
 * - Las ventas del período: LÍNEA PRIMERO y barras de segunda (pedido del
 *   04-11-2026, ya con el gráfico andando: la línea lee mejor la semana).
 * - Las ventas por hora: barras, o línea para ver cómo sube y baja el día.
 * - Los repartos (lo más vendido, qué días, quién vende): barras, o rueda para
 *   ver la parte de cada uno en el total.
 */

export type VistaDeVentas = 'barras' | 'linea'
export type VistaDeReparto = 'barras' | 'rueda'

export interface OpcionDeVista<T extends string> {
  id: T
  label: string
}

export const VISTAS_DE_VENTAS: readonly OpcionDeVista<VistaDeVentas>[] = [
  { id: 'linea', label: 'Línea' },
  { id: 'barras', label: 'Barras' },
]

export const VISTAS_DE_REPARTO: readonly OpcionDeVista<VistaDeReparto>[] = [
  { id: 'barras', label: 'Barras' },
  { id: 'rueda', label: 'Rueda' },
]

/** "A qué hora vendes": barras o línea, y la de siempre son las barras. */
export const VISTAS_POR_HORA: readonly OpcionDeVista<VistaDeVentas>[] = [
  { id: 'barras', label: 'Barras' },
  { id: 'linea', label: 'Línea' },
]

/**
 * Las horas del día como línea, SIN SALTOS: de la primera a la última hora con
 * ventas, y en cero las de en medio que no tuvieron. Las barras muestran solo
 * las horas con movimiento, pero una línea que une las 10 con las 14 dibuja
 * ventas a las 12 que no hubo.
 */
export function horasSeguidas<T extends { hora: number; total: number }>(filas: readonly T[]): { hora: number; total: number }[] {
  if (filas.length === 0) return []
  const porHora = new Map(filas.map((f) => [f.hora, f.total]))
  const desde = Math.min(...filas.map((f) => f.hora))
  const hasta = Math.max(...filas.map((f) => f.hora))
  return Array.from({ length: hasta - desde + 1 }, (_, i) => ({ hora: desde + i, total: porHora.get(desde + i) ?? 0 }))
}

/**
 * Las horas que dibuja el gráfico de "A qué hora vendes": las seguidas, y si
 * son menos de `minimo`, con horas vacías antes y después (una y una, sin salir
 * del día) hasta juntarlas. Con ventas a una sola hora, la única barra ocupaba
 * todo el ancho y no se entendía qué mostraba (04-11-2026).
 */
export function horasDelGrafico<T extends { hora: number; total: number }>(
  filas: readonly T[],
  minimo = 8,
): { hora: number; total: number }[] {
  const seguidas = horasSeguidas(filas)
  if (seguidas.length === 0 || seguidas.length >= minimo) return seguidas
  const porHora = new Map(seguidas.map((f) => [f.hora, f.total]))
  let desde = seguidas[0].hora
  let hasta = seguidas[seguidas.length - 1].hora
  let antes = true
  while (hasta - desde + 1 < minimo && (desde > 0 || hasta < 23)) {
    if ((antes && desde > 0) || hasta >= 23) desde--
    else hasta++
    antes = !antes
  }
  return Array.from({ length: hasta - desde + 1 }, (_, i) => ({ hora: desde + i, total: porHora.get(desde + i) ?? 0 }))
}
