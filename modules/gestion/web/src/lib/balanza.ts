/**
 * LA ETIQUETA QUE IMPRIME LA BALANZA.
 *
 * El pan, el queso y la fruta se pesan, y hoy el cajero mira la balanza y tipea
 * el número: se equivoca de coma y cobra diez veces más o diez veces menos, con
 * el cliente adelante y sin que nada avise.
 *
 * La salida SIN comprar hardware es la etiqueta que la balanza ya imprime. Es
 * un código de barras EAN-13 que empieza con 2 —el prefijo reservado para uso
 * interno del comercio, que ninguna marca puede usar— y trae adentro el código
 * del producto y el peso o el precio. Hay dos formas de armarla:
 *
 *     20 CCCCC NNNNN D        2 CCCCC NNNNN X D
 *     │  │     │     │        │ │     │     │ │
 *     │  │     │     │        │ │     │     │ └─ dígito verificador
 *     │  │     │     │        │ │     │     └─── relleno, no se lee
 *     │  │     │     │        │ │     └───────── el peso o el precio
 *     │  │     │     │        │ └─────────────── el producto en la balanza
 *     │  │     │     │        └───────────────── un dígito fijo
 *     │  │     │     └─ dígito verificador
 *     │  │     └─────── el peso en gramos, o el precio en pesos
 *     │  └───────────── el código del producto en la balanza
 *     └──────────────── dos dígitos fijos
 *
 * La de la izquierda es como sale de fábrica la mayoría de las balanzas. La de
 * la derecha es la única que el mostrador leía hasta el 22-10-2026, y leer una
 * con la regla de la otra corre todo un lugar: la marraqueta de 0,640 kg
 * (`2000012006401`) se leía como el producto 00001 con 20,064 kg.
 *
 * NADA DE ESTO SE PUEDE ADIVINAR: `01234` puede ser 1,234 kg o $1.234, y las
 * dos formas son plausibles. Lo dice la configuración del negocio, que el dueño
 * elige probando una etiqueta de su balanza; sin configurar, la etiqueta se lee
 * como un código de barras común y no pasa nada raro.
 */

import { pesoParaMonto, renglonEnUnidadAlternativa } from './unidades'

export type FormatoBalanza = 'peso' | 'precio'

/** Cuántos dígitos fijos trae la etiqueta antes del producto. */
export type PrefijoBalanza = 1 | 2

export interface EtiquetaDeBalanza {
  /** El código con el que hay que buscar el producto en el catálogo. */
  codigoProducto: string
  /** Kilos, cuando la balanza imprime peso. */
  peso: number | null
  /** Pesos, cuando la balanza imprime el total a cobrar. */
  precio: number | null
}

/**
 * El dígito verificador del EAN-13 cuadra. Una etiqueta arrugada o tipeada a
 * mano con un número cambiado no cuadra, y leerla igual le cobraría a un
 * cliente real un peso que nadie pesó.
 */
function verificadorCuadra(codigo: string): boolean {
  const digitos = codigo.split('').map(Number)
  const verificador = digitos.pop() as number
  const suma = digitos.reverse().reduce((s, n, i) => s + n * (i % 2 === 0 ? 3 : 1), 0)
  return (10 - (suma % 10)) % 10 === verificador
}

/**
 * Lee la etiqueta, o `null` si el código no es una.
 *
 * Se exige el largo EXACTO de 13 dígitos y el prefijo 2: un código más corto que
 * empiece con 2 es un código inventado por el comerciante, y leerlo como
 * etiqueta le cobraría un peso arbitrario a un cliente real.
 */
export function leerEtiquetaDeBalanza(
  codigo: string,
  formato: FormatoBalanza | null,
  prefijo: PrefijoBalanza,
): EtiquetaDeBalanza | null {
  if (formato === null) return null
  const limpio = codigo.trim()
  if (!/^2\d{12}$/.test(limpio) || !verificadorCuadra(limpio)) return null

  const codigoProducto = limpio.slice(prefijo, prefijo + 5)
  const valor = Number(limpio.slice(prefijo + 5, prefijo + 10))
  // Cinco ceros es una etiqueta mal impresa: cobrar $0 o pesar 0 kg no es una
  // venta, es un error que hay que ver.
  if (valor <= 0) return null

  return {
    codigoProducto,
    // El peso viaja en gramos: 01234 son 1,234 kg.
    peso: formato === 'peso' ? valor / 1000 : null,
    precio: formato === 'precio' ? valor : null,
  }
}

export interface RenglonDeEtiqueta {
  cantidad: number
  precio: number
  descuento: number
  /** Si el renglón va en kilos (lo que se pesa) o de a uno. */
  porPeso: boolean
}

/**
 * EL RENGLÓN QUE ARMA LA ETIQUETA.
 *
 * Con el peso adentro es directo: esos kilos al precio por kilo.
 *
 * Con el precio adentro, la balanza ya hizo la cuenta y se cobra ese total
 * exacto. Pero el renglón NO puede ir como "1 de $1.658": eso descontaba un
 * kilo entero del stock por cada bolsa, pesara lo que pesara, y en dos días el
 * stock del pan era inventado. Los kilos salen de dividir el total por el
 * precio por kilo, y el renglón se arma igual que la palta de a una (el unitario
 * hacia arriba y la diferencia al descuento), así el total queda exacto y el
 * stock baja lo que de verdad salió.
 *
 * Lo que no se pesa (una bandeja de precio fijo con etiqueta) sigue entrando de
 * a uno con el total de la etiqueta.
 */
export function renglonDeEtiqueta(
  etiqueta: EtiquetaDeBalanza,
  precioPorKilo: number,
  sePesa: boolean,
): RenglonDeEtiqueta {
  if (etiqueta.peso !== null) {
    return { cantidad: etiqueta.peso, precio: precioPorKilo, descuento: 0, porPeso: true }
  }
  const total = etiqueta.precio ?? 0
  const kilos = sePesa ? pesoParaMonto(total, precioPorKilo) : 0
  if (kilos <= 0) return { cantidad: 1, precio: total, descuento: 0, porPeso: false }
  return { ...renglonEnUnidadAlternativa(1, total, kilos), porPeso: true }
}
