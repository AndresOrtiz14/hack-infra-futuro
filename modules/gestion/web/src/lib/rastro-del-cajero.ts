/**
 * EL DESCUENTO A MANO SOBRE EL TOPE DEL NEGOCIO.
 *
 * Hasta el tope (20% si nadie lo cambió) el cajero lo da solo. Más que eso, al
 * cobrar se pide la clave de un administrador: sin esto, regalar la mitad de la
 * cuenta no dejaba rastro y el dueño solo veía la caja con menos plata.
 *
 * Un descuento ya autorizado no se vuelve a pedir, salvo que CREZCA EN %:
 * lo autorizado es un porcentaje, no un monto. Comparar pesos dejaba pasar el
 * caso de bajar la cantidad con el mismo descuento (un 30% que quedaba en 60%
 * sin volver a pedir la clave), y el servidor ahora lo revisa igual.
 */
export interface RenglonConDescuento {
  id: string
  descripcion: string
  precio: number
  cantidad: number
  /** El descuento a mano, en pesos. */
  descuento: number
  /** El mayor % de descuento que un administrador ya autorizó para este renglón. */
  porcentajeAutorizado?: number
  /**
   * La autorización que devolvió el servidor (`autorizacionId`), la que se
   * manda con la venta. Un servidor de antes no la devuelve.
   */
  autorizacionId?: string
}

/** De cuánto es el descuento, en % de lo que vale el renglón. */
export function porcentajeDelDescuento(r: Pick<RenglonConDescuento, 'precio' | 'cantidad' | 'descuento'>): number {
  const bruto = Math.round(r.precio * r.cantidad)
  if (bruto <= 0 || r.descuento <= 0) return 0
  return Math.round((r.descuento / bruto) * 1000) / 10
}

/** ¿Este descuento pasa el tope? `tope` null o indefinido = sin tope. */
export function pasaElTope(r: RenglonConDescuento, tope: number | null | undefined): boolean {
  if (tope == null) return false
  return r.descuento > 0 && porcentajeDelDescuento(r) > tope
}

/** Los renglones que necesitan la clave antes de cobrar. */
export function descuentosSinAutorizar<T extends RenglonConDescuento>(
  renglones: readonly T[],
  tope: number | null | undefined,
): T[] {
  return renglones.filter(
    (r) => pasaElTope(r, tope) && (r.porcentajeAutorizado === undefined || porcentajeDelDescuento(r) > r.porcentajeAutorizado),
  )
}

/**
 * La autorización que va con la venta: la del mayor % autorizado entre los
 * renglones que pasan el tope. El servidor pide UNA que alcance para el mayor
 * descuento de la cuenta; como cada autorización nueva se pide por el mayor %
 * de toda la cuenta (ver `resumenDelDescuento`), la última siempre alcanza.
 */
export function autorizacionParaLaVenta(
  renglones: readonly RenglonConDescuento[],
  tope: number | null | undefined,
): string | undefined {
  let mejor: RenglonConDescuento | undefined
  for (const r of renglones) {
    if (!pasaElTope(r, tope) || r.autorizacionId === undefined) continue
    if (mejor === undefined || (r.porcentajeAutorizado ?? 0) > (mejor.porcentajeAutorizado ?? 0)) mejor = r
  }
  return mejor?.autorizacionId
}

/**
 * Marca como autorizados los renglones que pasan el tope, con el % que tienen
 * ahora y la autorización que la cubre. Los demás quedan como estaban.
 */
export function marcarAutorizados<T extends RenglonConDescuento>(
  renglones: readonly T[],
  tope: number | null | undefined,
  porcentaje: number,
  autorizacionId: string | undefined,
): T[] {
  return renglones.map((r) =>
    pasaElTope(r, tope) && porcentajeDelDescuento(r) <= porcentaje
      ? { ...r, porcentajeAutorizado: porcentaje, autorizacionId }
      : r,
  )
}

/** Olvida las autorizaciones (el servidor dijo que no alcanzan o ya se usaron). */
export function olvidarAutorizaciones<T extends RenglonConDescuento>(renglones: readonly T[]): T[] {
  return renglones.map((r) => {
    if (r.porcentajeAutorizado === undefined && r.autorizacionId === undefined) return r
    const resto = { ...r }
    delete resto.porcentajeAutorizado
    delete resto.autorizacionId
    return resto
  })
}

/**
 * Lo que se le manda al servidor: el % que se autoriza, la suma y sobre qué
 * (los renglones que piden la clave). El % es el mayor de TODA la cuenta
 * (`cuenta`, si viene): el servidor revisa la venta entera contra una sola
 * autorización, así que la nueva tiene que alcanzar también para lo que ya se
 * había autorizado antes.
 */
export function resumenDelDescuento(
  renglones: readonly RenglonConDescuento[],
  cuenta: readonly RenglonConDescuento[] = renglones,
): {
  porcentaje: number
  monto: number
  sobre: string
} {
  return {
    porcentaje: Math.max(0, ...renglones.map(porcentajeDelDescuento), ...cuenta.map(porcentajeDelDescuento)),
    monto: renglones.reduce((suma, r) => suma + r.descuento, 0),
    sobre: renglones
      .map((r) => r.descripcion)
      .join(', ')
      .slice(0, 200),
  }
}
