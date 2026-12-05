/**
 * EL IMPUESTO A LAS BEBIDAS (ILA), LA COPIA DEL FRONT.
 *
 * Va encima del IVA en los licores, vinos, cervezas y bebidas. La botillería
 * que le vende al público lo paga en la factura del proveedor y no lo recupera:
 * para ella es costo, y sin sumarlo el margen de cada botella sale inflado.
 *
 * La tabla que manda es la del backend (`src/shared/domain/impuesto-a-las-bebidas.ts`).
 * Esta copia existe para que la pantalla muestre el impuesto mientras se anota
 * la compra, antes de guardar. Si cambia una tasa, cambia en los dos lados: el
 * test de esta tabla y el del backend verifican los mismos números del Formato
 * DTE del SII, sin cambios desde el 01-10-2014.
 *
 * Se guarda el CÓDIGO del SII, no la tasa. La tasa va en décimas de por ciento
 * (315 = 31,5 %) para que la cuenta sea con enteros hasta la última división.
 */

export const CODIGOS_ILA = ['24', '25', '26', '27', '271'] as const

export type CodigoIla = (typeof CODIGOS_ILA)[number]

export const DECIMAS_DE_TASA_ILA: Readonly<Record<CodigoIla, number>> = {
  '24': 315,
  '25': 205,
  '26': 205,
  '27': 100,
  '271': 180,
}

export const NOMBRE_ILA: Readonly<Record<CodigoIla, string>> = {
  '24': 'Licores y destilados',
  '25': 'Vinos',
  '26': 'Cervezas y otras alcohólicas',
  '27': 'Bebidas',
  '271': 'Bebidas con mucha azúcar',
}

export function esCodigoIla(valor: unknown): valor is CodigoIla {
  return typeof valor === 'string' && (CODIGOS_ILA as readonly string[]).includes(valor)
}

/** La tasa en por ciento: 31.5, 20.5, 10, 18. */
export function tasaIla(codigo: CodigoIla): number {
  return DECIMAS_DE_TASA_ILA[codigo] / 10
}

/** "Licores y destilados · 31,5 %": lo que ve el comerciante. */
export function rotuloIla(codigo: CodigoIla): string {
  return `${NOMBRE_ILA[codigo]} · ${tasaIla(codigo).toLocaleString('es-CL')} %`
}

/** Las opciones del selector de la ficha, con "No paga" primero. */
export const OPCIONES_ILA: ReadonlyArray<{ valor: CodigoIla | ''; texto: string }> = [
  { valor: '', texto: 'No paga' },
  ...CODIGOS_ILA.map((codigo) => ({ valor: codigo, texto: rotuloIla(codigo) })),
]

/**
 * La línea de "Cómo se calcula", en Reportes y en la ficha: el margen de las
 * bebidas usa el costo con el impuesto, porque es lo que de verdad costaron.
 */
export const EN_LAS_BEBIDAS_EL_COSTO_LLEVA_EL_ILA =
  'En las bebidas, el costo incluye el impuesto a las bebidas que pagaste al proveedor: no lo recuperas, así que es parte de lo que te costó.'

/** El ILA sobre un neto, redondeado al peso. Nunca sobre el IVA, ni el IVA sobre él. */
export function montoIla(codigo: CodigoIla, neto: number): number {
  return Math.round((neto * DECIMAS_DE_TASA_ILA[codigo]) / 1000)
}

/**
 * CUÁNDO SE PREGUNTA POR EL IMPUESTO A LAS BEBIDAS.
 *
 * En la botillería, el almacén y el mayorista casi todo lo que se vende lo
 * paga. En la panadería sería un campo más que no significa nada, así que ahí
 * no se muestra salvo que el producto ya tenga uno puesto, para que se pueda
 * ver y sacar. Hasta el 24-10-2026 también lo prendía el horario de venta de
 * alcohol, que salió del sistema.
 */
export function vendeBebidas(config: { rubro?: string | null } | null | undefined): boolean {
  if (!config) return false
  return ['botilleria', 'almacen', 'distribuidora'].includes(config.rubro ?? '')
}

/** Lo que se pagó de un código en la compra, con lo que el sistema calculó. */
export interface IlaDeUnCodigo {
  codigo: CodigoIla
  /** La suma de los netos de los renglones de ese código. */
  base: number
  /** Lo que sale de la tabla, sobre la suma, redondeado una vez. */
  calculado: number
  /** Lo que se va a guardar: el calculado o el corregido a mano. */
  monto: number
  corregido: boolean
}

/**
 * EL IMPUESTO A LAS BEBIDAS DE UNA COMPRA A MANO, COMO LO CALCULA EL SERVIDOR.
 *
 * Por código y sobre la SUMA de sus renglones, redondeando una vez, que es como
 * lo calcula el proveedor en su factura: sumar renglón por renglón descuadra
 * por un peso. Si la persona corrigió el total de un código, gana lo que dice
 * el papel. En el orden de la tabla, igual que el servidor.
 */
export function ilaDeLaCompra(
  renglones: ReadonlyArray<{ codigoIla: CodigoIla | null; neto: number }>,
  correcciones: Partial<Record<CodigoIla, number>> = {},
): IlaDeUnCodigo[] {
  const resultado: IlaDeUnCodigo[] = []
  for (const codigo of CODIGOS_ILA) {
    const deEste = renglones.filter((r) => r.codigoIla === codigo)
    if (deEste.length === 0) continue
    const base = deEste.reduce((suma, r) => suma + r.neto, 0)
    const calculado = montoIla(codigo, base)
    const corregido = correcciones[codigo]
    const monto = corregido !== undefined && Number.isFinite(corregido) ? Math.round(corregido) : calculado
    if (monto === 0 && calculado === 0) continue
    resultado.push({ codigo, base, calculado, monto, corregido: monto !== calculado })
  }
  return resultado
}
