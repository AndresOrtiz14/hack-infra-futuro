import { cantidad as cantidadEnTexto } from '../../lib/format'

/**
 * STOCK DESDE LA CAJA (Danilo, 31-10-2026: "falta que se pueda agregar stock
 * e inventario"). Llega el camión, el cajero escanea la caja de bebidas y
 * escribe cuántas llegaron, sin salir al sistema. Si el código no existe, lo
 * crea ahí mismo con su precio.
 *
 * Necesita internet: el stock lo lleva el sistema, y una llegada anotada en un
 * solo computador no la vería nadie más.
 */

/**
 * LO QUE SE ESCRIBE EN "LLEGARON": "24", "1,5" o "1.5" para lo que se pesa.
 * Con coma, como se escribe en Chile. Lo que va por unidad no lleva decimales.
 * `null` si no es un número que sirva.
 */
export function leerCantidad(texto: string, porUnidad: boolean): number | null {
  const limpio = texto.trim().replace(/\s/g, '').replace(',', '.')
  if (limpio === '' || !/^\d+(\.\d+)?$/.test(limpio)) return null
  const n = Number(limpio)
  if (!Number.isFinite(n)) return null
  if (porUnidad && !Number.isInteger(n)) return null
  return Math.round(n * 1000) / 1000
}

/** Lo que se suma, para ver antes de apretar: "Quedan 36". */
export function cuantoQueda(hay: number | null, llegaron: number | null, porBulto: number): number | null {
  if (hay === null || llegaron === null) return null
  return Math.round((hay + llegaron * porBulto) * 1000) / 1000
}

/** Cuántas unidades trae el bulto que se puede elegir ("Caja de 24"), o `null` si no hay. */
export function unidadesDelBulto(p: { presentacion?: string | null; unidadesPorBulto?: number | null }): number | null {
  const n = p.unidadesPorBulto ?? null
  return p.presentacion && n !== null && n > 1 ? n : null
}

export type QueSeAnoto = 'llego' | 'corregido' | 'nuevo'

/** Una línea de "Anotado hoy". */
export interface Anotado {
  id: string
  nombre: string
  que: QueSeAnoto
  /** Las unidades que llegaron, o lo que quedó al corregir. */
  cantidad: number
  unidad: string
  /** Lo que hay después. `null` si no se supo. */
  queda: number | null
  /** ISO. */
  cuando: string
}

/** "+24", "Quedan 10", "Nuevo · 12 kg". */
export function textoDelAnotado(a: Pick<Anotado, 'que' | 'cantidad' | 'unidad'>): string {
  const n = cantidadEnTexto(a.cantidad, a.unidad)
  if (a.que === 'llego') return `+${n}`
  if (a.que === 'corregido') return `Quedan ${n}`
  return `Nuevo · ${n}`
}

// ---------- Lo anotado hoy, en este computador ----------

const clave = (negocio: string, dia: string) => `gestio.caja.stock-anotado:${negocio}:${dia}`

/** Lo anotado hoy en este computador. Si no se puede leer, nada: es solo para mirar. */
export function leerAnotado(negocio: string, dia: string, guardado: Pick<Storage, 'getItem'> = sessionStorage): Anotado[] {
  try {
    const crudo = guardado.getItem(clave(negocio, dia))
    const lista: unknown = crudo ? JSON.parse(crudo) : []
    return Array.isArray(lista) ? (lista as Anotado[]) : []
  } catch {
    return []
  }
}

export function guardarAnotado(negocio: string, dia: string, lista: Anotado[], guardado: Pick<Storage, 'setItem'> = sessionStorage): void {
  try {
    guardado.setItem(clave(negocio, dia), JSON.stringify(lista.slice(0, 50)))
  } catch {
    /* sin espacio o bloqueado: la lista sigue en pantalla */
  }
}

// ---------- La lista al entrar (15-11-2026) ----------

/**
 * AL ENTRAR A STOCK SE VEN LOS PRODUCTOS, no una pantalla vacía: "¿Qué
 * llegó?" sola confundía, había que saber qué buscar antes de ver nada. Arriba
 * va lo que se acabó y lo que se está acabando; el buscador filtra esta misma
 * lista.
 */
export type EstadoDelStock = 'sin_stock' | 'por_acabarse' | 'con_stock' | 'sin_dato'

/** Lo que importa de la ficha de stock para la lista. */
export interface FichaParaLaLista {
  cantidad: number
  stockMinimo: number
}

/**
 * En qué está el producto. "Por acabarse" es la misma regla del servidor
 * (`estaBajoMinimo`): lo que hay es igual o menor al mínimo, con un mínimo
 * puesto. Sin ficha, o si se prepara en el momento, no hay número que mirar.
 */
export function estadoDelStock(ficha: FichaParaLaLista | null | undefined, sePrepara = false): EstadoDelStock {
  if (sePrepara || ficha == null) return 'sin_dato'
  if (ficha.cantidad <= 0) return 'sin_stock'
  if (ficha.stockMinimo > 0 && ficha.cantidad <= ficha.stockMinimo) return 'por_acabarse'
  return 'con_stock'
}

export type FiltroDelStock = 'todos' | 'por_acabarse' | 'sin_stock'

export interface FilaDelStock<P> {
  producto: P
  ficha: FichaParaLaLista | null
  estado: EstadoDelStock
}

const ORDEN_DEL_ESTADO: Record<EstadoDelStock, number> = { sin_stock: 0, por_acabarse: 1, con_stock: 2, sin_dato: 3 }

/**
 * LAS FILAS DE LA LISTA. Sin buscar: primero lo que se acabó, después lo que
 * se está acabando, y el resto por nombre. Buscando: en el orden del
 * buscador (lo que más se parece arriba), que es lo que se espera al escribir.
 * La cuenta de cada filtro es sobre lo buscado, así el número del botón dice
 * cuántos va a mostrar.
 */
export function filasDelStock<P extends { id: string; nombre: string; sePrepara?: boolean }>(
  productos: readonly P[],
  fichas: ReadonlyMap<string, FichaParaLaLista>,
  { buscados, filtro }: { buscados: readonly P[] | null; filtro: FiltroDelStock },
): { filas: FilaDelStock<P>[]; cuenta: Record<FiltroDelStock, number> } {
  const fila = (producto: P): FilaDelStock<P> => {
    const ficha = fichas.get(producto.id) ?? null
    return { producto, ficha, estado: estadoDelStock(ficha, producto.sePrepara === true) }
  }
  const base =
    buscados !== null
      ? buscados.map(fila)
      : productos
          .map(fila)
          .sort(
            (a, b) =>
              ORDEN_DEL_ESTADO[a.estado] - ORDEN_DEL_ESTADO[b.estado] ||
              a.producto.nombre.localeCompare(b.producto.nombre, 'es', { sensitivity: 'base' }),
          )
  const cuenta: Record<FiltroDelStock, number> = {
    todos: base.length,
    por_acabarse: base.filter((f) => f.estado === 'por_acabarse').length,
    sin_stock: base.filter((f) => f.estado === 'sin_stock').length,
  }
  return { filas: filtro === 'todos' ? base : base.filter((f) => f.estado === filtro), cuenta }
}
