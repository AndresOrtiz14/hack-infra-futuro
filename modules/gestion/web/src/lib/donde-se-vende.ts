import type { Presentacion } from '../api/productos'
import { formasDelCodigo } from './codigo-barras'
import { codigosDePresentaciones } from './presentaciones'

/**
 * LO QUE NO SE VENDE EN ESTE LOCAL (24-10-2026). En la ficha del producto se
 * puede apagar en un local: ahí no aparece en el mostrador ni en el conteo, y
 * su stock se conserva.
 */

/** Los productos sin los apagados en este local. */
export function sinLosApagados<T extends { id: string }>(productos: T[], apagados: readonly string[]): T[] {
  if (apagados.length === 0) return productos
  const fuera = new Set(apagados)
  return productos.filter((p) => !fuera.has(p.id))
}

/**
 * Si lo que pasó la pistola es un producto apagado en este local, el aviso que
 * hay que dar. Sin esto caía en "no está en el catálogo" y el cajero lo cargaba
 * de nuevo, duplicado.
 */
export function avisoDeApagado<T extends { id: string; nombre: string }>(
  productos: T[],
  apagados: readonly string[],
  esElCodigo: (producto: T) => boolean,
): string | null {
  if (apagados.length === 0) return null
  const fuera = new Set(apagados)
  const producto = productos.find((p) => fuera.has(p.id) && esElCodigo(p))
  return producto === undefined
    ? null
    : `${producto.nombre} no se vende en este local. Si quieres venderlo acá, préndelo en su ficha, en Productos.`
}

/**
 * EL AVISO, CON CUALQUIER CÓDIGO DEL PRODUCTO APAGADO (revisión del 24-10): el
 * suyo, los alternativos (con su gemelo UPC/EAN, como el mostrador) y el de sus
 * presentaciones. Con solo el código principal, el six-pack de un producto
 * apagado, o la etiqueta de la balanza, caían en "no está en el catálogo".
 */
export function avisoDeApagadoDelCodigo<
  T extends {
    id: string
    nombre: string
    codigo?: string | null
    codigosAlternativos?: readonly string[] | null
    presentaciones?: Presentacion[] | null
  },
>(productos: T[], apagados: readonly string[], codigo: string): string | null {
  const buscado = formasDelCodigo(codigo)
  if (buscado[0] === '') return null
  return avisoDeApagado(productos, apagados, (p) =>
    [p.codigo ?? '', ...(p.codigosAlternativos ?? []), ...codigosDePresentaciones(p)]
      .filter((c) => c !== '')
      .some((c) => formasDelCodigo(c).some((f) => buscado.includes(f))),
  )
}
