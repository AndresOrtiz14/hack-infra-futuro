import { costoParaGuardar } from './costo-neto'
import { sePesaOMide } from './unidades'

/** Una fila de la planilla, lo que de ella importa acá. */
export interface FilaDelDia {
  productoId: string
  unidad: string
  /** Un backend anterior no la manda. */
  categoria?: string | null
  precio: number
  costo: number | null
}

/**
 * LO QUE SE GUARDA: solo lo que el comerciante tocó Y que además cambia.
 *
 * El campo que se tocó y se dejó vacío no es cero: es que no se cambia (antes
 * se guardaba el producto a $0). El precio y el costo van por separado: el que
 * solo anotó lo que pagó en el mercado no le cambia el precio a nadie.
 */
export function cambiosDelDia(
  filas: readonly FilaDelDia[],
  precios: Record<string, string>,
  costos: Record<string, string>,
): Array<{ productoId: string; precio?: number; costo?: number }> {
  const porId = new Map(filas.map((f) => [f.productoId, f]))
  const leer = (texto: string | undefined): number | null => {
    if (texto === undefined || texto.trim() === '') return null
    const n = Math.round(Number(texto))
    return Number.isFinite(n) && n >= 0 ? n : null
  }
  const ids = new Set([...Object.keys(precios), ...Object.keys(costos)])
  const cambios: Array<{ productoId: string; precio?: number; costo?: number }> = []
  for (const productoId of ids) {
    const fila = porId.get(productoId)
    if (fila === undefined) continue
    const precio = leer(precios[productoId])
    const costo = leer(costos[productoId])
    const cambio: { productoId: string; precio?: number; costo?: number } = { productoId }
    if (precio !== null && precio !== fila.precio) cambio.precio = precio
    if (costo !== null && costo !== fila.costo) cambio.costo = costo
    if (cambio.precio !== undefined || cambio.costo !== undefined) cambios.push(cambio)
  }
  return cambios
}

/**
 * LO QUE SE MIRA: el verdulero rehace las verduras, no los quinientos productos
 * del almacén. "Solo lo que se vende por kilo" y el estante achican la lista a
 * lo que de verdad cambia de precio cada mañana.
 */
export function filtrarPlanilla<T extends FilaDelDia>(
  filas: readonly T[],
  filtro: { soloPorKilo: boolean; categoria: string },
): T[] {
  return filas.filter(
    (f) =>
      (!filtro.soloPorKilo || sePesaOMide(f.unidad)) &&
      (filtro.categoria === '' || (f.categoria ?? '') === filtro.categoria),
  )
}

/** Los estantes que hay en la planilla, en orden. Vacío si el backend no manda la categoría. */
export function categoriasDeLaPlanilla(filas: readonly FilaDelDia[]): string[] {
  return [...new Set(filas.map((f) => (f.categoria ?? '').trim()).filter((c) => c !== ''))].sort((a, b) =>
    a.localeCompare(b, 'es'),
  )
}

/**
 * EL COSTO DE HOY SE GUARDA NETO, como en Productos. El que vuelve del
 * mercado trae la factura con IVA: si marca "lo escribo con IVA", lo que tipeó
 * se pasa a neto acá (ver `lib/costo-neto`), para guardar y para "Deja".
 */
export function costosNetos(costos: Record<string, string>, conIva: boolean): Record<string, string> {
  if (!conIva) return costos
  return Object.fromEntries(Object.entries(costos).map(([id, escrito]) => [id, costoParaGuardar(escrito, true)]))
}

/** A cuánto se redondea el precio nuevo: $1 (sin redondear), $10 o $50. */
export type Redondeo = 1 | 10 | 50

export interface PrecioQueQueda {
  productoId: string
  nombre: string
  antes: number
  queda: number
}

/** Cuánto se puede subir o bajar de una vez: bajar más del 90% o subir más del triple es un error de tipeo. */
export const PORCENTAJE_MINIMO = -90
export const PORCENTAJE_MAXIMO = 200

/**
 * SUBIR O BAJAR UN PORCENTAJE A TODO UN ESTANTE (24-10-2026).
 *
 * "Subió la cerveza un 8%": antes eran cuarenta precios tipeados a mano. Acá se
 * calcula cómo queda cada uno, redondeado a $10 o $50 (al más cercano: $1.234
 * a $10 es $1.230, a $50 es $1.250), para mostrarlo ANTES de guardar. Ningún
 * precio queda en cero: lo menos es el redondeo. Los que no cambian (ya
 * redondeados al mismo número) no se mandan.
 */
export function preciosConPorcentaje<T extends FilaDelDia & { nombre: string }>(
  filas: readonly T[],
  opciones: { categoria: string; porcentaje: number; redondeo: Redondeo },
): PrecioQueQueda[] {
  const { categoria, porcentaje, redondeo } = opciones
  if (!Number.isFinite(porcentaje) || porcentaje === 0) return []
  if (porcentaje < PORCENTAJE_MINIMO || porcentaje > PORCENTAJE_MAXIMO) return []
  return filas
    .filter((f) => categoria !== '' && (f.categoria ?? '').trim() === categoria && f.precio > 0)
    .map((f) => {
      const exacto = f.precio * (1 + porcentaje / 100)
      const queda = Math.max(redondeo, Math.round(exacto / redondeo) * redondeo)
      return { productoId: f.productoId, nombre: f.nombre, antes: f.precio, queda }
    })
    .filter((p) => p.queda !== p.antes)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
}

/** Lee lo que se tipeó como porcentaje ("8", "8,5", "-5"). `null` si no se entiende. */
export function leerPorcentaje(texto: string): number | null {
  const limpio = texto.trim().replace(',', '.').replace('%', '')
  if (limpio === '') return null
  const n = Number(limpio)
  return Number.isFinite(n) ? n : null
}
