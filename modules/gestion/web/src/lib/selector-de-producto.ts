import { avisoDeLosQueNoSeVen, buscadorDe, camposDeProducto, type Buscador } from './buscar'

/**
 * ELEGIR UN PRODUCTO ENTRE OCHOCIENTOS.
 *
 * En Compras y en Promociones el producto se elegía de una lista desplegable
 * del navegador: 827 opciones, sin orden alfabético, sin buscador y sin lector
 * de códigos. Acá vive la decisión de qué mostrar, que es lo único que se puede
 * probar sin montar la pantalla; el componente (`SelectorDeProducto`) solo la
 * pinta.
 *
 * Las reglas de búsqueda son las MISMAS de Vender (ver `lib/buscar`): sin
 * tildes, las palabras en cualquier orden, y el código entero o un pedazo.
 */

/** Lo mínimo que el selector necesita de un producto. */
export interface ProductoElegible {
  id: string
  nombre: string
  codigo?: string | null
  codigosAlternativos?: readonly string[] | null
}

/** Alfabético como lo lee una persona: sin que las tildes ni las mayúsculas manden. */
export function ordenadosPorNombre<T extends { nombre: string }>(productos: readonly T[]): T[] {
  return [...productos].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }))
}

/** Prepara el buscador del selector. Va dentro de un `useMemo` que dependa de la lista. */
export function buscadorDelSelector<T extends ProductoElegible>(productos: readonly T[]): Buscador<T> {
  return buscadorDe(ordenadosPorNombre(productos), camposDeProducto)
}

export interface LoQueSeVeAlElegir<T> {
  /** Los productos que se muestran para tocar, ya recortados. */
  opciones: T[]
  /** "y 819 más, sigue escribiendo", o null cuando se ven todos. */
  aviso: string | null
  /** true cuando se escribió algo y no calza ningún producto. */
  sinResultados: boolean
}

/**
 * QUÉ SE VE EN LA LISTA.
 *
 * Sin nada escrito se muestran los primeros en orden alfabético, no nada: el
 * que abre el selector para mirar qué hay tiene que ver algo, y el que sabe el
 * nombre escribe y filtra. Con algo escrito manda el buscador de Vender.
 */
export function loQueSeVeAlElegir<T extends ProductoElegible>(input: {
  buscador: Buscador<T>
  /** La lista completa, ya ordenada (la misma que se le dio al buscador). */
  ordenados: readonly T[]
  consulta: string
  /** Cuántos caben en pantalla sin tapar el resto del formulario. */
  tope?: number
}): LoQueSeVeAlElegir<T> {
  const tope = input.tope ?? 8
  if (input.consulta.trim() === '') {
    return {
      opciones: input.ordenados.slice(0, tope),
      aviso: avisoDeLosQueNoSeVen(input.ordenados.length, Math.min(tope, input.ordenados.length)),
      sinResultados: false,
    }
  }
  const { primeros, total } = input.buscador.buscar(input.consulta, tope)
  return {
    opciones: primeros,
    aviso: avisoDeLosQueNoSeVen(total, primeros.length),
    sinResultados: total === 0,
  }
}

/**
 * QUÉ DICE EL CAMPO.
 *
 * Mientras se escribe, lo escrito. Con un producto ya elegido y sin escribir,
 * su nombre: el campo tiene que decir qué quedó puesto, o el renglón se lee
 * vacío y se elige dos veces el mismo producto.
 */
export function textoDelCampo(input: {
  consulta: string
  escribiendo: boolean
  elegido: { nombre: string } | null
}): string {
  if (input.escribiendo) return input.consulta
  return input.elegido?.nombre ?? ''
}

/**
 * A QUIÉN ELIGE EL ENTER.
 *
 * Con algo escrito (a mano o pasado el lector), al primero de la lista: es lo
 * que hace que el lector de códigos sirva sin tocar la pantalla.
 *
 * SIN NADA ESCRITO, A NADIE. Ahí la lista son los primeros del alfabeto, no una
 * búsqueda, y el Enter del que entró al campo y siguió de largo es el del
 * formulario, no una elección: eligiendo igual, la promoción se guardaba con el
 * primer producto en orden alfabético sin que nadie lo hubiera elegido.
 */
export function elQueEligeElEnter<T extends ProductoElegible>(input: {
  consulta: string
  opciones: readonly T[]
}): T | null {
  if (input.consulta.trim() === '') return null
  return input.opciones[0] ?? null
}
