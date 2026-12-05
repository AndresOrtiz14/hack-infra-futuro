/**
 * EL ORDEN Y LOS FILTROS DE CADA COLUMNA (03-12-2026).
 *
 * Van en la dirección, como la búsqueda y la página: el que ordenó por margen y
 * abrió una ficha vuelve a lo mismo. Productos y Stock se los piden al servidor
 * (tienen una pantalla de dos mil); Cambiar precios y "Bajar a Excel" los
 * aplican acá con `ordenarYFiltrar`, que sigue las mismas reglas.
 */

export interface Orden {
  columna: string
  sentido: 'sube' | 'baja'
}

export interface Rango {
  desde: number | null
  hasta: number | null
}

/** Los rangos puestos, por columna. */
export type Rangos = Record<string, Rango>

const numero = (texto: string | undefined): number | null => {
  if (texto === undefined || texto.trim() === '') return null
  const n = Number(texto)
  return Number.isFinite(n) ? n : null
}

/** De "precio:1000:2000,margen::15" a los rangos. Lo que no se entiende no filtra. */
export function leerRangos(texto: string | null): Rangos {
  const rangos: Rangos = {}
  for (const parte of (texto ?? '').split(',')) {
    const [columna, desde, hasta] = parte.split(':')
    const rango = { desde: numero(desde), hasta: numero(hasta) }
    if (/^[a-z]+$/.test(columna) && (rango.desde !== null || rango.hasta !== null)) rangos[columna] = rango
  }
  return rangos
}

/** Al revés: como van en la dirección y como los pide el servidor. Vacío si no hay ninguno. */
export function escribirRangos(rangos: Rangos): string {
  return Object.entries(rangos)
    .filter(([, r]) => r.desde !== null || r.hasta !== null)
    .map(([columna, r]) => `${columna}:${r.desde ?? ''}:${r.hasta ?? ''}`)
    .join(',')
}

/** El orden de la dirección, o `null` si no hay o es de una columna que esta tabla no ordena. */
export function leerOrden(params: URLSearchParams, columnas: readonly string[]): Orden | null {
  const columna = params.get('orden')
  if (columna === null || !columnas.includes(columna)) return null
  return { columna, sentido: params.get('sentido') === 'baja' ? 'baja' : 'sube' }
}

/** Lo que se agrega al pedir una página: nada si no hay orden ni filtros. */
export function parametrosDeLaTabla({ orden, rangos }: { orden?: Orden | null; rangos?: Rangos }): Record<string, string> {
  const escritos = escribirRangos(rangos ?? {})
  return {
    ...(orden ? { orden: orden.columna, sentido: orden.sentido } : {}),
    ...(escritos !== '' ? { rangos: escritos } : {}),
  }
}

/**
 * LAS MISMAS REGLAS DEL SERVIDOR, ACÁ. Lo que no tiene el dato no entra en
 * ningún rango y va al final en los dos sentidos: un producto sin costo no es
 * "el de menor costo". Los empates quedan en el orden en que venían.
 */
export function ordenarYFiltrar<T>(
  filas: readonly T[],
  { orden, rangos }: { orden: Orden | null; rangos: Rangos },
  valorDe: (fila: T, columna: string) => string | number | null,
): T[] {
  const dentro = filas.filter((f) =>
    Object.entries(rangos).every(([columna, { desde, hasta }]) => {
      const v = valorDe(f, columna)
      return typeof v === 'number' && (desde === null || v >= desde) && (hasta === null || v <= hasta)
    }),
  )
  if (orden === null) return dentro
  const signo = orden.sentido === 'sube' ? 1 : -1
  return dentro
    .map((fila) => ({ fila, valor: valorDe(fila, orden.columna) }))
    .sort((a, b) => {
      if (a.valor === null || b.valor === null) return Number(a.valor === null) - Number(b.valor === null)
      if (typeof a.valor === 'number' && typeof b.valor === 'number') return signo * (a.valor - b.valor)
      return signo * String(a.valor).localeCompare(String(b.valor), 'es')
    })
    .map((x) => x.fila)
}
