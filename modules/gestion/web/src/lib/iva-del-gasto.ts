/**
 * EL IVA DE LA FACTURA DEL GASTO (24-10-2026).
 *
 * "Lo que quedó" restaba los gastos con IVA, aunque el IVA de una factura se
 * recupera como crédito fiscal y las ventas ya se cuentan sin IVA: el negocio
 * se veía ganando menos de lo que ganaba. Ahora el gasto dice si trae factura
 * y su IVA, y se resta el neto. Lo que no trae factura se resta entero.
 */

/** El IVA que va incluido en un total con el 19%: lo que se le sugiere al anotar. */
export function ivaIncluido(total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0
  return Math.round((total * 19) / 119)
}

/**
 * Lo que se manda: sin factura, nada (el gasto se resta entero, como siempre);
 * con factura, el IVA escrito o, si no se escribió, el 19% incluido. `error`
 * si el IVA no cabe en el total.
 */
export function ivaParaGuardar(
  conFactura: boolean,
  ivaEscrito: string,
  monto: number,
): { ivaFactura?: number; error?: string } {
  if (!conFactura) return {}
  const limpio = ivaEscrito.replace(/\./g, '').trim()
  const iva = limpio === '' ? ivaIncluido(monto) : Math.round(Number(limpio))
  if (!Number.isFinite(iva) || iva < 0) return { error: 'Escribe el IVA que dice la factura, en pesos.' }
  if (iva >= monto) return { error: 'El IVA tiene que ser menor que el total del gasto.' }
  return { ivaFactura: iva }
}

/** Lo que resta un gasto en las cuentas del negocio: el neto si trae factura. */
export function loQueRestaElGasto(g: { monto: number; ivaFactura?: number | null }): number {
  return g.monto - (g.ivaFactura ?? 0)
}

/**
 * UNA SOLA CIFRA DE GASTO (28-11-2026). Reportes sumaba los gastos con IVA justo
 * encima de "Lo que quedó", que los resta sin el IVA de su factura, y el Resumen
 * ya los mostraba sin IVA: tres pantallas, dos cifras para lo mismo. Los mismos
 * gastos, cada uno con el monto que resta, para sumarlos o repartirlos por local
 * con las funciones de siempre.
 */
export function conLoQueResta<T extends { monto: number; ivaFactura?: number | null }>(gastos: readonly T[]): T[] {
  return gastos.map((g) => ({ ...g, monto: loQueRestaElGasto(g) }))
}

/** Lo que se dice al lado de la cifra: es la misma que resta Lo que quedó. */
export const GASTOS_SIN_IVA = 'Sin el IVA de sus facturas, como se restan en Lo que quedó.'
