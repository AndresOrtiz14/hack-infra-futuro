import type { Presentacion } from '../../api/productos'
import { leerEtiquetaDeBalanza, type EtiquetaDeBalanza, type FormatoBalanza, type PrefijoBalanza } from '../../lib/balanza'
import { formasDelCodigo } from '../../lib/codigo-barras'
import { presentacionDelCodigo } from '../../lib/presentaciones'

/**
 * LO QUE ENTRA POR EL BUSCADOR DE LA CAJA: la pistola o el teclado.
 *
 * Es la misma regla del mostrador del sistema (`onSearchKey` de `POS.tsx`),
 * copiada acá y no importada porque allá vive adentro del componente y esa
 * pantalla no se toca. Si una de las dos cambia, conviene mirar la otra: el
 * cajero que pasa de un mostrador al otro espera que la pistola haga lo mismo.
 *
 * El orden importa y es el de allá:
 * 1. la etiqueta de la balanza, que trae el producto y el peso adentro;
 * 2. el código exacto, por cualquiera de los códigos del producto;
 * 3. el código de un six-pack o de una caja;
 * 4. lo escrito, contra la lista de lo que calza.
 */

/** Lo mínimo que se mira de un producto para encontrarlo. */
export interface ProductoParaEscanear {
  id: string
  codigo?: string | null
  codigosAlternativos?: string[]
  presentaciones?: Presentacion[] | null
}

/**
 * Todos los códigos con los que se encuentra un producto, en minúscula.
 *
 * La misma mercadería convive en góndola con más de un envase y cada uno trae
 * su código; con su gemelo, porque el UPC-A de 12 y su EAN-13 con cero
 * adelante son el mismo y la pistola manda uno u otro.
 */
export function codigosDe(p: ProductoParaEscanear): string[] {
  return [p.codigo ?? '', ...(p.codigosAlternativos ?? [])].filter((c) => c !== '').flatMap(formasDelCodigo)
}

/**
 * "6*cristal", "6 cristal", "1,5 queso" o "cristal": cantidad y término.
 *
 * Un código de barras puro (solo dígitos) NO se lee como cantidad. Con coma
 * decimal además de punto, que es como se escribe en Chile. `dicha` dice si el
 * cajero escribió la cantidad: lo que se pesa sin cantidad dicha se pregunta.
 */
export function parseEntrada(raw: string): { qty: number; term: string; dicha: boolean } {
  const t = raw.trim()
  const numero = '(\\d+(?:[.,]\\d+)?)'
  const m = t.match(new RegExp(`^${numero}\\s*\\*\\s*(.+)$`)) ?? t.match(new RegExp(`^${numero}\\s+(\\D.*)$`))
  if (m) {
    const qty = parseFloat(m[1].replace(',', '.'))
    return { qty: qty > 0 ? qty : 1, term: m[2].trim(), dicha: qty > 0 }
  }
  return { qty: 1, term: t, dicha: false }
}

export type LoQueEntro<P> =
  | { tipo: 'nada' }
  | { tipo: 'balanza'; producto: P; etiqueta: EtiquetaDeBalanza }
  /** Es una etiqueta de balanza bien leída, pero de un producto que no está. */
  | { tipo: 'balanza-sin-producto'; codigo: string }
  | { tipo: 'presentacion'; producto: P; presentacion: Presentacion; cuantas: number }
  | { tipo: 'producto'; producto: P; cantidad: number; dicha: boolean; porCodigo: boolean }
  | { tipo: 'no-encontrado'; termino: string }

/**
 * QUÉ ES LO QUE SE ESCANEÓ O SE ESCRIBIÓ, sin tocar nada todavía.
 *
 * `candidatos` es la lista corta que se ve bajo el buscador (lo que calza con
 * lo escrito) y `elegido` la fila marcada con las flechas: si no hay código
 * exacto, entra esa.
 */
export function queEntro<P extends ProductoParaEscanear>(
  texto: string,
  productos: readonly P[],
  balanza: { formato: FormatoBalanza | null; prefijo: PrefijoBalanza },
  candidatos: readonly P[] = [],
  elegido = 0,
): LoQueEntro<P> {
  const entrada = parseEntrada(texto)
  const t = entrada.term.toLowerCase()
  if (t === '') return { tipo: 'nada' }

  const etiqueta = leerEtiquetaDeBalanza(entrada.term, balanza.formato, balanza.prefijo)
  if (etiqueta !== null) {
    const pesado = productos.find((p) => codigosDe(p).includes(etiqueta.codigoProducto))
    return pesado === undefined
      ? { tipo: 'balanza-sin-producto', codigo: etiqueta.codigoProducto }
      : { tipo: 'balanza', producto: pesado, etiqueta }
  }

  const exacto = productos.find((p) => codigosDe(p).includes(t))
  if (exacto === undefined) {
    const deUnaPresentacion = presentacionDelCodigo(productos, t)
    if (deUnaPresentacion !== null) {
      return { tipo: 'presentacion', ...deUnaPresentacion, cuantas: entrada.qty }
    }
  }
  const pick = exacto ?? candidatos[elegido] ?? candidatos[0]
  if (pick === undefined) return { tipo: 'no-encontrado', termino: entrada.term }
  return { tipo: 'producto', producto: pick, cantidad: entrada.qty, dicha: entrada.dicha, porCodigo: exacto !== undefined }
}
