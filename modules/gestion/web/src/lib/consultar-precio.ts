import { formasDelCodigo } from './codigo-barras'
import type { Buscador } from './buscar'

/** Lo que se le muestra al cajero después de apretar Enter en "Ver un precio". */
export type ResultadoDeConsulta<T> = { tipo: 'encontrado'; producto: T } | { tipo: 'no_esta' }

/**
 * QUÉ PRODUCTO ES LO QUE SE ESCANEÓ O ESCRIBIÓ, sin agregarlo a ninguna venta.
 *
 * La misma regla que el buscador de Vender: primero cualquiera de sus códigos
 * exacto, y si no, lo más probable por nombre. Así el precio que se ve acá es
 * el del producto que habría entrado a la cuenta con el mismo Enter.
 *
 * Existe porque don Claudio usaba la cuenta para ver precios: pasaba el
 * producto por la pistola y después la vaciaba (64 veces del 13 al 17-10, casi
 * siempre con un solo producto). Cada una quedaba como una venta empezada y
 * cancelada, y el cliente esperaba a que vaciara antes de seguir.
 *
 * null si no hay nada escrito.
 */
export function consultarPrecio<
  T extends {
    codigo?: string | null
    codigosAlternativos?: readonly string[] | null
    /** El código del six-pack o de la caja también encuentra al producto. */
    presentaciones?: ReadonlyArray<{ codigos: readonly string[] }> | null
  },
>(
  escrito: string,
  productos: readonly T[],
  buscador: Buscador<T>,
): ResultadoDeConsulta<T> | null {
  const t = escrito.trim().toLowerCase()
  if (!t) return null
  // Con su gemelo: el UPC-A de 12 y su EAN-13 con cero adelante son el mismo código.
  const exacto = productos.find((p) =>
    [p.codigo ?? '', ...(p.codigosAlternativos ?? []), ...(p.presentaciones ?? []).flatMap((x) => x.codigos)].some(
      (c) => c !== '' && formasDelCodigo(c).includes(t),
    ),
  )
  const producto = exacto ?? buscador.buscar(t, 1).primeros[0]
  return producto === undefined ? { tipo: 'no_esta' } : { tipo: 'encontrado', producto }
}
