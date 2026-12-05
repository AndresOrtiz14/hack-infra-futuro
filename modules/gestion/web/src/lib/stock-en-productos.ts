import type { Stock } from '../api/inventario'
import { cantidad } from './format'
import { lecturaDeLaFicha } from './ficha-de-stock'

/**
 * CUÁNTO QUEDA, EN LA LISTA DE PRODUCTOS.
 *
 * Productos decía el precio, el costo y el margen, pero no cuánto quedaba: para
 * saber si había que pedir el que se estaba mirando, había que salir a Stock y
 * buscarlo de nuevo. Ahora la tabla lleva una columna angosta con lo que hay.
 *
 * Las fichas son LAS MISMAS que trae Stock y con la misma clave de memoria
 * (`stock:existencias`, ver `lib/memoria-de-pantalla`): pasar de Productos a
 * Stock, o al revés, muestra al tiro lo que ya llegó en vez de pedirlo otra vez.
 */

/** La clave con que Stock recuerda sus fichas: usar otra sería pedirlas dos veces. */
export const CLAVE_DE_LAS_FICHAS = 'stock:existencias'

/** Las fichas por producto, para no recorrer la lista entera en cada fila. */
export function fichasPorProducto(stocks: readonly Stock[] | null): Map<string, Stock> {
  return new Map((stocks ?? []).map((s) => [s.productoId, s]))
}

export interface StockDeLaFila {
  /** "12", "0,5 kg". Nunca menos de cero: lo vendido de más se dice aparte. */
  texto: string
  /** Lo vendido de más, "3 kg", o `null`. */
  faltan: string | null
  /** El mismo color que en Stock: rojo sin stock, ámbar bajo el mínimo. */
  tono: string
}

/**
 * Lo que dice la columna para un producto. `null` si no tiene ficha (un
 * servicio, o un producto que no lleva stock): ahí la celda queda en blanco en
 * vez de decir "0", que se leería como que se acabó.
 */
export function stockDeLaFila(ficha: Stock | undefined, unidad: string | null | undefined): StockDeLaFila | null {
  if (ficha === undefined) return null
  const { enGondola, faltan, tono } = lecturaDeLaFicha(ficha, null)
  return {
    texto: cantidad(enGondola, unidad),
    faltan: faltan !== null ? cantidad(faltan, unidad) : null,
    tono,
  }
}
