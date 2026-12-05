import { clp } from './format'
import { MARGEN_MUY_ALTO } from './precio-fuera-de-rango'
import { margenSobreElCosto, type PrecioConCosto } from './que-deja'

/**
 * Margen sobre el costo, listo para pintar. La cuenta es una sola y vive en
 * `lib/que-deja`: sobre el precio SIN IVA, que es lo único que queda en el
 * negocio.
 */
export function margen(p: PrecioConCosto): string {
  const pct = margenSobreElCosto(p)
  return pct === null ? '' : `${pct}%`
}

/**
 * EL COSTO Y EL MARGEN EN UNA LÍNEA, PARA EL CELULAR.
 *
 * En el teléfono las columnas Costo y Margen quedaban fuera de la pantalla, a
 * la derecha, y nadie se entera de que hay que deslizar la tabla. Se esconden y
 * van debajo del nombre: "costo $2.100 · margen 16%". Sin costo cargado no dice
 * nada, igual que las columnas vacías.
 */
export function costoYMargen(p: PrecioConCosto): string {
  if (!p.costo || p.costo <= 0) return ''
  return `costo ${clp(p.costo)} · margen ${margen(p)}`
}

/** Bajo esto el margen se marca: el producto se vende casi al costo. */
export const MARGEN_BAJO = 15

/**
 * DE QUÉ COLOR VA EL MARGEN. Iba todo en verde: 11 %, 13 % y 42 % con el mismo
 * verde, y en el resto del sistema el verde quiere decir "está bien". El aceite
 * con 11 % se leía como bueno y el precio bajo pasaba sin que el dueño lo notara.
 *
 * - `normal`: en letra de siempre, sin opinar.
 * - `bajo`: bajo 15 %, en ámbar: deja poco, vale mirarlo.
 * - `raro`: cero o negativo (se vende a pérdida), o más de 300 %, que casi
 *   siempre es un cero de más en el precio (ver `lib/precio-fuera-de-rango`).
 *   En rojo.
 *
 * Sin margen (sin costo) no hay nada que pintar: `normal`.
 */
export type TonoDelMargen = 'normal' | 'bajo' | 'raro'

export function tonoDelMargen(pct: number | null): TonoDelMargen {
  if (pct === null) return 'normal'
  if (pct <= 0 || pct > MARGEN_MUY_ALTO) return 'raro'
  if (pct < MARGEN_BAJO) return 'bajo'
  return 'normal'
}

/** La clase del color para la columna Margen. */
export function colorDelMargen(p: PrecioConCosto): string {
  return { normal: 'text-tinta', bajo: 'text-alerta', raro: 'text-error' }[tonoDelMargen(margenSobreElCosto(p))]
}

/**
 * "MARGEN" DICE LO MISMO EN PRODUCTOS Y EN REPORTES (#163 de la lista del
 * 29-11). En Productos era el % sobre el costo y en Reportes los pesos que
 * deja: mismo nombre, dos cosas. Ahora los dos dicen el % (la cuenta de
 * `margenSobreElCosto`) y Reportes pone los pesos al lado: "16% · deja $618".
 * Sin costo, nada; con el costo en cero, solo los pesos.
 */
export function margenConLoQueDeja(pct: number | null, deja: number | null): string {
  if (deja === null) return ''
  return pct === null ? `deja ${clp(deja)}` : `${pct}% · deja ${clp(deja)}`
}
