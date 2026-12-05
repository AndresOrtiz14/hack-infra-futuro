import { conMiles } from './format'

/**
 * BUSCAR COMO ESCRIBE LA GENTE.
 *
 * En el mesón nadie pone tildes ni respeta el orden del nombre: se escribe
 * "azucar", "jamon", "colun" o "fideos 400", y el catálogo dice "Azúcar",
 * "Jamón", "Leche Colún" y "Fideos spaghetti 400 g". Comparar el texto tal cual
 * no encontraba nada, y con Enter se abría "Esto todavía no está cargado": el
 * producto terminaba cargado dos veces o vendido suelto, sin descontar stock.
 *
 * Las reglas, iguales en Vender, Productos, Stock y Clientes:
 *
 * - Sin tildes ni mayúsculas: "azucar" encuentra "Azúcar" y "nino" "Niño".
 * - Todas las palabras, en cualquier orden y separadas: "fideos 400" y
 *   "spaghetti fideos" encuentran "Fideos spaghetti 400 g". (En Vender un
 *   número al principio sigue siendo la cantidad: "2 azucar" son dos azúcares.)
 * - El código de barras se busca como lo manda la pistola: solo, en una sola
 *   palabra, entero o un pedazo, y en cualquiera de los códigos del producto.
 *   Con dos palabras se busca en el nombre: "fideos 500" no puede traer los
 *   fideos de 400 porque su código tiene un 500 adentro, que es lo que pasa
 *   con cualquier número de tres cifras y un código de trece. Enter elegiría
 *   el producto equivocado.
 *
 * EL CATÁLOGO SE PREPARA UNA VEZ. Con tres mil productos, quitarle las tildes a
 * cada nombre en cada tecla es trabajo repetido. `buscadorDe` lo hace al llegar
 * la lista (va dentro de un `useMemo`) y lo que corre por tecla es solo
 * normalizar lo escrito y un `includes` por producto.
 */

/** Lo escrito, en la forma en que se compara: sin tildes, en minúscula y con un espacio entre palabras. */
export function paraComparar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Las palabras de una búsqueda, ya normalizadas. Vacía si no se escribió nada. */
export function palabrasDe(consulta: string): string[] {
  const texto = paraComparar(consulta)
  return texto === '' ? [] : texto.split(' ')
}

/** Lo que se mira de cada cosa al buscarla. */
export interface CamposDeBusqueda {
  nombre: string
  codigos?: readonly (string | null | undefined)[]
  /** Lo demás que también se encuentra escribiéndolo, como la categoría. */
  otros?: readonly (string | null | undefined)[]
}

interface Preparado {
  nombre: string
  codigos: string[]
  /**
   * El nombre y los otros campos juntos, separados por un salto de línea que
   * ninguna palabra trae: una palabra calza entera dentro de UN campo, nunca
   * pegando el final de uno con el principio del siguiente.
   */
  texto: string
}

function preparar(campos: CamposDeBusqueda): Preparado {
  const nombre = paraComparar(campos.nombre)
  const codigos = (campos.codigos ?? []).map((c) => paraComparar(c ?? '')).filter((c) => c !== '')
  const otros = (campos.otros ?? []).map((o) => paraComparar(o ?? '')).filter((o) => o !== '')
  return { nombre, codigos, texto: [nombre, ...otros].join('\n') }
}

function calza(p: Preparado, palabras: readonly string[]): boolean {
  if (palabras.length === 1) {
    const [palabra] = palabras
    return p.texto.includes(palabra) || p.codigos.some((c) => c.includes(palabra))
  }
  for (const palabra of palabras) if (!p.texto.includes(palabra)) return false
  return true
}

/** Si la palabra aparece en el nombre al principio de alguna de sus palabras ("400" en "fideos 400 g"). */
function empiezaUnaPalabra(nombre: string, palabra: string): boolean {
  for (let i = nombre.indexOf(palabra); i !== -1; i = nombre.indexOf(palabra, i + 1)) {
    if (i === 0 || !/[a-z0-9]/.test(nombre[i - 1])) return true
  }
  return false
}

/**
 * QUÉ VA PRIMERO. Enter elige el primero de la lista, así que el orden importa:
 * con "pan" tiene que salir "Pan amasado" antes que "Empanada de pino".
 *
 * 0. El código entero (se escaneó o se tipeó completo).
 * 1. El nombre empieza con lo escrito.
 * 2. Cada palabra escrita empieza una palabra del nombre.
 * 3. El resto: la palabra está en medio de otra, en un pedazo de código o en la categoría.
 *
 * Dentro de cada grupo se respeta el orden en que venía la lista.
 */
function prioridad(p: Preparado, palabras: readonly string[], frase: string): number {
  if (p.codigos.includes(frase)) return 0
  if (p.nombre.startsWith(frase)) return 1
  if (palabras.every((palabra) => empiezaUnaPalabra(p.nombre, palabra))) return 2
  return 3
}

export interface Buscador<T> {
  /**
   * Para filtrar una lista que después se ordena a su manera: `lista.filter(buscador.filtro(q))`.
   * Sin nada escrito deja pasar todo. Lo que no venía en la lista preparada no calza.
   */
  filtro(consulta: string): (item: T) => boolean
  /** Los que calzan, lo más probable primero, cortados en `tope`, y cuántos calzan en total. */
  buscar(consulta: string, tope?: number): { primeros: T[]; total: number }
}

/** Prepara una lista para buscar en ella. Va dentro de un `useMemo` que dependa de la lista. */
export function buscadorDe<T>(items: readonly T[], campos: (item: T) => CamposDeBusqueda): Buscador<T> {
  const preparados = items.map((item) => ({ item, p: preparar(campos(item)) }))
  const porItem = new Map(preparados.map(({ item, p }) => [item, p]))

  return {
    filtro(consulta) {
      const palabras = palabrasDe(consulta)
      if (palabras.length === 0) return () => true
      return (item) => {
        const p = porItem.get(item)
        return p !== undefined && calza(p, palabras)
      }
    },
    buscar(consulta, tope = Infinity) {
      const palabras = palabrasDe(consulta)
      if (palabras.length === 0) return { primeros: [], total: 0 }
      const frase = palabras.join(' ')
      const encontrados = preparados
        .filter(({ p }) => calza(p, palabras))
        .map(({ item, p }, orden) => ({ item, orden, prioridad: prioridad(p, palabras, frase) }))
        .sort((a, b) => a.prioridad - b.prioridad || a.orden - b.orden)
      return { primeros: encontrados.slice(0, tope).map((e) => e.item), total: encontrados.length }
    },
  }
}

/**
 * Nombre y todos los códigos de barras de un producto: lo que se busca en
 * Vender y en Stock. También el SKU ("CR-470", el código propio del negocio) y
 * sus presentaciones: "six-pack" encuentra la cerveza que se vende en six-pack,
 * y el código de la caja la encuentra a ella.
 */
export function camposDeProducto(p: {
  nombre: string
  codigo?: string | null
  codigosAlternativos?: readonly string[] | null
  sku?: string | null
  presentaciones?: ReadonlyArray<{ nombre: string; codigos: readonly string[] }> | null
}): CamposDeBusqueda {
  const presentaciones = p.presentaciones ?? []
  return {
    nombre: p.nombre,
    codigos: [p.codigo, ...(p.codigosAlternativos ?? []), p.sku, ...presentaciones.flatMap((x) => x.codigos)],
    // El SKU va también acá: "CR-470" se parte en dos palabras al buscar, y
    // dos palabras se buscan en el texto, no en los códigos.
    otros: [p.sku, ...presentaciones.map((x) => x.nombre)],
  }
}

/**
 * EL AVISO DE QUE HAY MÁS. La lista de Vender muestra pocos para que quepan
 * sobre el teclado; sin decirlo, el que no aparecía parecía no existir.
 * `null` si se ven todos.
 */
export function avisoDeLosQueNoSeVen(total: number, mostrados: number): string | null {
  const faltan = total - mostrados
  return faltan > 0 ? `y ${conMiles(String(faltan))} más, sigue escribiendo` : null
}
