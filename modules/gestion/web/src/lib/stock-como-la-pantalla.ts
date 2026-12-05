import type { Producto } from '../api/productos'
import type { Stock } from '../api/inventario'
import { buscadorDe, camposDeProducto } from './buscar'
import { ordenarYFiltrar, type Orden, type Rangos } from './orden-y-filtros'

/** Una ficha de stock con su producto: una fila de la pantalla Stock. */
export interface FilaDeStock {
  producto: Producto
  stock: Stock
}

/**
 * LO QUE SE BAJA A EXCEL DESDE STOCK ES LO QUE SE ESTÁ MIRANDO, ENTERO.
 *
 * Con la lista de a una página la pantalla tiene 50 fichas; el Excel trae
 * todas las que calzan con la pestaña y la búsqueda. Son las mismas reglas que
 * usa el servidor para la página y que usaba la pantalla antes: cada ficha con
 * su producto, la búsqueda sin la categoría (`camposDeProducto`), y primero el
 * faltante, después lo que hay que reponer, el resto por nombre.
 */
export function filasComoLaPantalla(
  productos: Producto[],
  fichas: Stock[],
  {
    vista,
    buscar,
    orden = null,
    rangos = {},
  }: { vista: 'todas' | 'bajo' | 'negativo'; buscar: string; orden?: Orden | null; rangos?: Rangos },
): FilaDeStock[] {
  const porId = new Map(productos.map((p) => [p.id, p]))
  const calza = buscadorDe(productos, camposDeProducto).filtro(buscar)
  const calzan = fichas
    .flatMap((stock) => {
      const producto = porId.get(stock.productoId)
      return producto ? [{ producto, stock }] : []
    })
    .filter((f) => vista !== 'bajo' || f.stock.bajoMinimo)
    .filter((f) => vista !== 'negativo' || f.stock.cantidad < 0)
    .filter((f) => calza(f.producto))
    .sort((a, b) => {
      // El negativo va primero: es plata mal contada, no una alerta de reposición.
      const negA = a.stock.cantidad < 0
      const negB = b.stock.cantidad < 0
      if (negA !== negB) return negA ? -1 : 1
      if (a.stock.bajoMinimo !== b.stock.bajoMinimo) return a.stock.bajoMinimo ? -1 : 1
      return a.producto.nombre.localeCompare(b.producto.nombre)
    })
  return ordenarYFiltrar(calzan, { orden, rangos }, ({ producto, stock }, columna) => {
    if (columna === 'nombre') return producto.nombre
    if (columna === 'stock') return stock.cantidad
    if (columna === 'minimo') return stock.stockMinimo
    return producto.costo === null ? null : Math.max(0, stock.cantidad) * producto.costo
  })
}
