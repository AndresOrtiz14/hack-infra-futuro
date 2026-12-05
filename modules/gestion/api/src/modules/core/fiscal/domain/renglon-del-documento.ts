/**
 * EL PRECIO Y LA REBAJA DE UNA LÍNEA, ESCRITOS PARA QUE LA CUENTA CUADRE
 * (24-10-2026).
 *
 * El SII lee cada línea como `PrcItem x QtyItem - DescuentoMonto = MontoItem`
 * (Formato DTE v2.2, campo 38 del detalle). La venta guarda su línea en neto,
 * derivada del precio con IVA de la línea entera, y el documento escribía el
 * neto por unidad redondeado al peso y sin la rebaja: 3 x $1.990 declaraba
 * 3 x 1.672 = 5.016 en una línea de 5.017, y "te lo dejo en $5.000" declaraba
 * 5.016 en una línea de 4.202. El SII no rechaza por esto, pero el documento
 * decía un precio que no era el cobrado.
 *
 * Acá el precio va con sus decimales (el esquema acepta hasta 6, `Dec12_6Type`
 * en la factura y `Dec5Type` en la boleta, los dos de 6 decimales) y lo que
 * falta para llegar al monto de la línea va como `DescuentoMonto`, que es
 * justamente la rebaja (el "te lo dejo en", el precio de la caja de 24). El
 * monto de la línea no se toca: es el que calculó la venta y el que suman los
 * totales.
 */

/** Lo que dice el esquema del SII: 12 enteros y 6 decimales. */
export function conSeisDecimales(valor: number): number {
  return Math.round(valor * 1e6) / 1e6;
}

export interface LineaParaElDocumento {
  cantidad: number;
  /** Neto por unidad, en pesos enteros, como lo guarda la venta. */
  precioUnitario: number;
  /** Por unidad, IVA incluido. `null` en las líneas que la venta guarda en neto. */
  precioUnitarioBruto: number | null;
  /** La rebaja de la línea, con IVA, como la guarda la venta. 0 si no tiene. */
  descuentoBruto: number;
  /** El monto de la línea, ya rebajado, como lo calculó la venta. */
  monto: number;
  exenta: boolean;
}

/**
 * El precio por unidad que va al documento y la rebaja que lo lleva hasta el
 * monto de la línea. Sin rebaja, `descuentoMonto` no viene.
 */
export function precioYRebajaDeLaLinea(linea: LineaParaElDocumento): {
  precioUnitario: number;
  descuentoMonto?: number;
} {
  if (linea.precioUnitarioBruto === null || linea.precioUnitarioBruto <= 0 || !(linea.cantidad > 0)) {
    // La línea en neto ya cuadra: su monto ES el precio por la cantidad.
    return { precioUnitario: linea.precioUnitario };
  }
  // El mismo factor con que la venta saca el neto (`LineaVenta.subtotal`).
  const factor = linea.exenta ? 1 : 1 / (1 + 19 / 100);
  let precio = conSeisDecimales(linea.precioUnitarioBruto * factor);
  let sinRebaja = Math.round(precio * linea.cantidad);
  const sinRebajaDeVerdad = !(linea.descuentoBruto > 0);
  if (sinRebaja < linea.monto || (sinRebajaDeVerdad && sinRebaja !== linea.monto)) {
    // Solo con cantidades con decimales (0,333 kg): la venta redondea el bruto
    // de la línea antes de sacarle el IVA, y ese peso puede quedar arriba o
    // abajo. El precio se toma entonces del monto, que es lo que se cobró, y
    // no se inventa una rebaja de un peso que nadie hizo.
    precio = conSeisDecimales(linea.monto / linea.cantidad);
    sinRebaja = Math.round(precio * linea.cantidad);
  }
  const rebaja = sinRebaja - linea.monto;
  return rebaja > 0 ? { precioUnitario: precio, descuentoMonto: rebaja } : { precioUnitario: precio };
}
