import { cantidad } from './format'

/**
 * EL CIERRE DEL DÍA NO SUMA KILOS CON TORTAS.
 *
 * "Produjiste 23.8" salía de sumar 20,5 kg de pan con 3 tortas: un número que no
 * es nada. Los totales se juntan por unidad y se dicen como en el mostrador
 * ("20,5 kg · 3"), con coma y no con punto.
 */
export interface FilaDelCierre {
  unidad: string
  producido: number
  vendido: number
  perdido: number
}

export interface TotalDeUnaUnidad {
  unidad: string
  producido: number
  vendido: number
  perdido: number
}

const DE_A_UNO = new Set(['', 'un', 'u', 'unidad', 'unidades'])

function unidadComun(unidad: string): string {
  const u = unidad.trim().toLowerCase()
  return DE_A_UNO.has(u) ? 'un' : u
}

/** Los totales, uno por cada unidad que aparece en el día. Lo de a uno va primero. */
export function totalesPorUnidad(filas: readonly FilaDelCierre[]): TotalDeUnaUnidad[] {
  const grupos = new Map<string, TotalDeUnaUnidad>()
  for (const f of filas) {
    const unidad = unidadComun(f.unidad)
    const g = grupos.get(unidad) ?? { unidad, producido: 0, vendido: 0, perdido: 0 }
    g.producido += f.producido
    g.vendido += f.vendido
    g.perdido += f.perdido
    grupos.set(unidad, g)
  }
  return [...grupos.values()].sort((a, b) => (a.unidad === 'un' ? -1 : b.unidad === 'un' ? 1 : 0))
}

/** Un total escrito: "20,5 kg · 3". Sin nada anotado, "0". */
export function totalEscrito(
  totales: readonly TotalDeUnaUnidad[],
  campo: 'producido' | 'vendido' | 'perdido',
): string {
  if (totales.length === 0) return '0'
  return totales.map((t) => cantidad(Math.round(t[campo] * 1000) / 1000, t.unidad)).join(' · ')
}

/**
 * Cuánto se perdió de lo que se hizo, que es el número que decide cuánto
 * amasar mañana. Con una sola unidad, "8% de lo que hiciste"; con varias, por
 * unidad, porque un porcentaje que mezcla kilos y tortas tampoco es nada.
 */
export function notaDeLoPerdido(totales: readonly TotalDeUnaUnidad[]): string | undefined {
  const conProduccion = totales.filter((t) => t.producido > 0)
  if (conProduccion.length === 0) return undefined
  const pct = (t: TotalDeUnaUnidad) => Math.round((t.perdido / t.producido) * 100)
  if (conProduccion.length === 1) return `${pct(conProduccion[0])}% de lo que hiciste`
  return conProduccion
    .map((t) => `${pct(t)}% de ${t.unidad === 'un' ? 'lo de a uno' : `los ${t.unidad}`}`)
    .join(', ')
}

/**
 * LO QUE SE PUEDE ANOTAR COMO HORNEADA (29-11-2026): los productos, sin los
 * insumos de las recetas. La harina y la levadura se compran, no salen del
 * horno: anotarlas como producción sumaba stock que nadie hizo.
 */
export function loQueSeHornea<T extends { id: string }>(productos: readonly T[], insumos: readonly string[]): T[] {
  if (insumos.length === 0) return [...productos]
  const deCompra = new Set(insumos)
  return productos.filter((p) => !deCompra.has(p.id))
}
