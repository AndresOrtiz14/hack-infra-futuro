/**
 * LA SEGUNDA FORMA DE VENDER LO MISMO.
 *
 * La verdulería vende la palta por kilo y de a una. El renglón que se guarda va
 * SIEMPRE en la unidad base (los kilos), porque es lo que el stock descuenta y
 * lo que el documento le declara al SII.
 *
 * Espeja el cálculo del backend (`AgregarEnUnidadAlternativaUseCase`): el
 * unitario se redondea hacia arriba y la diferencia va al descuento, así el
 * total de la línea es exacto y el descuento nunca queda negativo, que es lo
 * único que el dominio no acepta.
 */
export interface RenglonEnUnidadAlternativa {
  /** En la unidad BASE: tres paltas de 0,25 kg son 0,75 kg. */
  cantidad: number
  /** Precio por unidad base, redondeado hacia arriba. */
  precio: number
  /** Lo que sobró del redondeo, para que el total quede exacto. */
  descuento: number
}

export function renglonEnUnidadAlternativa(
  cantidad: number,
  precioPorUnidadAlternativa: number,
  equivalencia: number,
): RenglonEnUnidadAlternativa {
  const cantidadBase = equivalencia * cantidad
  const totalLinea = precioPorUnidadAlternativa * cantidad
  const precio = Math.ceil(totalLinea / cantidadBase)
  return {
    cantidad: cantidadBase,
    precio,
    descuento: Math.round(precio * cantidadBase - totalLinea),
  }
}

/**
 * Lo que se cuenta de a uno o lo que se pesa y se mide. Se define por lista
 * blanca y NO como "todo lo que no sea 'un'": el campo del catálogo es texto
 * libre y ya hay productos con unidades como "Botella" o "caja", que son piezas
 * enteras. Con la regla al revés, una cerveza pasaba a venderse de a 0,1.
 */
const UNIDADES_FRACCIONABLES = new Set(['kg', 'g', 'gr', 'lt', 'l', 'ml', 'mt', 'm', 'cm'])

export function sePesaOMide(unidad: string | null | undefined): boolean {
  return UNIDADES_FRACCIONABLES.has((unidad ?? '').trim().toLowerCase())
}

/**
 * ¿HAY QUE PREGUNTAR CUÁNTO LLEVA? Lo que se pesa o se mide, cuando nadie dijo
 * la cantidad: ni la etiqueta de la balanza (que trae el peso), ni el cajero
 * escribiendo "0,5 queso".
 *
 * Antes entraba como 1 kg sin preguntar: el queso de $11.990 el kilo salía en
 * la boleta por $11.990 aunque el cliente llevara un cuarto, y si el cajero no
 * corregía el renglón a mano, se cobraba de más.
 */
export function hayQuePreguntarElPeso(unidad: string | null | undefined, cantidadDicha: boolean): boolean {
  return sePesaOMide(unidad) && !cantidadDicha
}

/**
 * "DAME DOS MIL DE QUESO": el peso que corresponde a esa plata, en la unidad
 * del producto, con tres decimales (lo que guarda la base). Nunca cero: lo más
 * chico que se vende es un gramo.
 */
export function pesoParaMonto(monto: number, precioPorUnidad: number): number {
  if (monto <= 0 || precioPorUnidad <= 0) return 0
  return Math.max(0.001, Math.round((monto / precioPorUnidad) * 1000) / 1000)
}
