import type { Producto } from '../api/productos'
import { buscadorDe, camposDeProducto } from './buscar'
import { mismaCategoria } from './categorias'
import { ordenarYFiltrar, type Orden, type Rangos } from './orden-y-filtros'
import { margenSobreElCosto } from './que-deja'

/** Lo que se está mirando en la pantalla Productos. */
export interface LoQueSeMira {
  vista: 'activos' | 'inactivos'
  /** '' = todas. */
  categoria: string
  buscar: string
  /** El orden y los filtros de las columnas. */
  orden?: Orden | null
  rangos?: Rangos
}

/**
 * LO QUE SE BAJA A EXCEL ES LO QUE SE ESTÁ MIRANDO, ENTERO.
 *
 * Con la lista de a una página, la pantalla muestra 50; el Excel tiene que
 * traer todos los que calzan con la pestaña, la categoría y la búsqueda, como
 * antes. Se filtra el catálogo entero con las mismas reglas que usa el
 * servidor para la página (`lib/buscar`, más la categoría), en orden
 * alfabético.
 */
export function productosComoLaPantalla(todos: Producto[], { vista, categoria, buscar, orden = null, rangos = {} }: LoQueSeMira): Producto[] {
  const buscador = buscadorDe(todos, (p) => {
    const campos = camposDeProducto(p)
    // El SKU y las presentaciones ya vienen en `otros`: se suma la categoría.
    return { ...campos, otros: [...(campos.otros ?? []), p.categoria] }
  })
  const calza = buscador.filtro(buscar)
  const calzan = todos
    .filter((p) => (vista === 'activos' ? p.activo : !p.activo))
    .filter((p) => categoria === '' || mismaCategoria(p.categoria, categoria))
    .filter(calza)
    .sort((a, b) => a.nombre.localeCompare(b.nombre))
  return ordenarYFiltrar(calzan, { orden, rangos }, (p, columna) =>
    columna === 'margen' ? margenSobreElCosto(p) : (p[columna as 'nombre' | 'codigo' | 'categoria' | 'precio' | 'costo'] ?? null),
  )
}
