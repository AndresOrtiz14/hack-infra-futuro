/**
 * El cálculo de la plata del POS, extraído del componente para poder testearlo.
 *
 * POR QUÉ IMPORTA QUE ESTÉ ACÁ: esto es un ESPEJO del backend
 * (`LineaVenta.subtotal()` en `src/modules/core/ventas/domain/entities/`). Si
 * uno de los dos cambia y el otro no, el ticket que se le entrega al cliente
 * deja de cuadrar con el DTE que se le manda al SII, y nadie se entera hasta
 * que reclama el contador. Mientras estas funciones vivían dentro de `POS.tsx`
 * no había forma de probar esa paridad.
 *
 * LA REGLA: precio bruto por línea. El total de la venta es la suma EXACTA de
 * los precios de góndola, peso a peso. El neto se deriva de la línea COMPLETA
 * (no por unidad, que acumularía error de redondeo) y el IVA es la diferencia,
 * nunca un cálculo aparte.
 */

/** IVA general de Chile. Las líneas exentas llevan tasa '0'. */
export const IVA = 0.19

export interface LineaPrecio {
  /** Precio unitario de góndola, IVA incluido. */
  precio: number
  cantidad: number
  /** Rebaja de la línea en pesos brutos. */
  descuento: number
  /**
   * Lo que sobra del redondeo del precio (el six-pack de $5.990 son 6 a $999 y
   * sobran $4). Se resta igual que la rebaja, pero NO es un descuento: no
   * cuenta para el tope ni le quita la promo al renglón.
   */
  redondeo?: number
  /** '19' gravada, '0' exenta. */
  tasaIva: string
}

/**
 * Lo que costaría la línea sin la rebaja, redondeado al peso.
 *
 * EL REDONDEO NO ES COSMÉTICO. En Chile no hay centavos y el backend rechaza
 * cualquier monto que no sea entero (`Money.desdePesos` lanza). Sin esto, una
 * venta por peso —0,755 kg de queso a $12.990— daba $9.807,45: la venta se
 * emitía pero **el cobro se rechazaba y la plata no entraba a la caja**, y el
 * cajero quedaba con un aviso de reparación que fallaba siempre.
 *
 * Redondea en la MULTIPLICACIÓN y no al final, que es exactamente lo que hace
 * `Money.multiplicarPor` en el backend (`Math.round(pesos * factor)`). El
 * descuento se resta después, ya en pesos enteros. Si se cambia el orden, el
 * ticket deja de coincidir con el documento.
 */
export function lineaBruto(it: LineaPrecio): number {
  return Math.round(it.precio * it.cantidad)
}

/** Lo que paga el cliente por esta línea. Nunca negativo. */
export function lineaTotal(it: LineaPrecio): number {
  return Math.max(0, lineaBruto(it) - it.descuento - (it.redondeo ?? 0))
}

/** Neto de la línea. En una exenta el neto ES el total: no hay IVA que sacar. */
export function lineaNeto(it: LineaPrecio): number {
  return it.tasaIva === '0' ? lineaTotal(it) : Math.round(lineaTotal(it) / (1 + IVA))
}

/** El IVA es la DIFERENCIA, no un cálculo propio: así total = neto + IVA siempre. */
export function lineaIva(it: LineaPrecio): number {
  return lineaTotal(it) - lineaNeto(it)
}

export function totalVenta(items: readonly LineaPrecio[]): number {
  return items.reduce((suma, it) => suma + lineaTotal(it), 0)
}

export function ivaVenta(items: readonly LineaPrecio[]): number {
  return items.reduce((suma, it) => suma + lineaIva(it), 0)
}

/** Solo lo exento, que en el DTE va en su propia casilla. */
export function exentoVenta(items: readonly LineaPrecio[]): number {
  return items.filter((it) => it.tasaIva === '0').reduce((suma, it) => suma + lineaTotal(it), 0)
}

/**
 * EL NETO DE LA VENTA ES SOLO LO GRAVADO.
 *
 * Lo exento NO tiene neto: va entero en su propia casilla del DTE, y si además
 * se suma acá queda contado dos veces. La invariante del documento es
 * neto + IVA + exento = total, y sumando todas las líneas se rompe apenas la
 * venta es mixta.
 *
 * Pasó en el papel: un ticket con un renglón libre exento imprimió
 * Neto $3.740 cuando el neto gravado era $1.130; los otros $2.610 eran lo
 * exento, que ya estaba impreso en su renglón.
 */
export function netoVenta(items: readonly LineaPrecio[]): number {
  return items.filter((it) => it.tasaIva !== '0').reduce((suma, it) => suma + lineaNeto(it), 0)
}

/**
 * EL ESCALÓN MAYORISTA: 1 a 9 un precio, 10 a 49 otro, 50 o más otro.
 *
 * Espeja `Producto.precioPorCantidad` del backend: gana el escalón MÁS ALTO que
 * la cantidad alcanza, porque si ganara el primero, el que más compra pagaría
 * más caro. `null` = no hay escalón que aplique y manda el precio de lista.
 */
export function precioPorCantidad(
  escalones: ReadonlyArray<{ desde: number; precio: number }> | undefined,
  cantidad: number,
): number | null {
  let elegido: { desde: number; precio: number } | null = null
  for (const escalon of escalones ?? []) {
    if (cantidad >= escalon.desde && (elegido === null || escalon.desde > elegido.desde)) {
      elegido = escalon
    }
  }
  return elegido?.precio ?? null
}
