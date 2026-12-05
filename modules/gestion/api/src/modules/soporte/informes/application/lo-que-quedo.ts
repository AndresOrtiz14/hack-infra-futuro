/**
 * LO QUE QUEDÓ DEL PERÍODO (19-10-2026): la pregunta de fondo del dueño, "¿gané
 * o perdí?", con la cuenta completa. El Resumen decía "ventas menos gastos" y
 * avisaba que no restaba lo que se pagó por la mercadería, que en un almacén es
 * casi todo: la cifra salía siempre muy por encima de la verdad.
 *
 *   ventas netas (sin IVA, menos lo devuelto)
 * − costo de lo vendido (menos el de lo que volvió)
 * − lo que se perdió: la merma y lo que faltó al contar, al costo (28-11-2026)
 * + la comisión de las recargas y pagos de cuentas (28-11-2026)
 * − gastos del período
 * = lo que quedó
 *
 * Lo vendido sin costo cargado no se puede restar: se dice cuántos productos
 * son y cuánto vendieron, para que el número no se lea como exacto.
 *
 * La mercadería pagada en Gastos tampoco se resta (28-11-2026): su costo ya
 * está en "costo de lo vendido", y restarla otra vez dejaba al almacén que
 * anota el pan del día en Gastos perdiendo plata todos los meses.
 */
export interface PartesDelPeriodo {
  /** Neto (sin IVA) de las ventas vigentes del período. */
  netoVendido: number;
  /** Neto de las notas de crédito del período sobre ventas que siguen vigentes. */
  netoDevuelto: number;
  /** Lo que costó lo vendido que tiene costo cargado. */
  costoVendido: number;
  /** El costo de lo que volvió con una nota de crédito. */
  costoDevuelto: number;
  /** La merma anotada del período, al costo. */
  merma: number;
  /** Lo que faltó al contar el stock, al costo (solo lo que faltó, ver la consulta). */
  faltoAlContar: number;
  /** La comisión de las recargas y pagos de cuentas vigentes. */
  comisionDeServicios: number;
  /** Cuántos productos distintos se vendieron sin costo cargado. */
  productosSinCosto: number;
  /** El neto de lo vendido sin costo: es lo que el resultado no alcanza a medir. */
  vendidoSinCosto: number;
  /** Los gastos que se restan: los del local, o todos mirando el negocio entero. */
  gastos: number;
  /** Parado en un local: los gastos generales del negocio, que se dicen aparte y no se restan. */
  gastosGenerales: number;
  /**
   * Lo pagado por mercadería en Gastos (sin IVA si trae factura). Se dice
   * aparte y NO se resta: lo que costó lo vendido ya se restó (28-11-2026).
   */
  gastosDeMercaderia: number;
}

export interface LoQueQuedo {
  ventasNetas: number;
  costoDeLoVendido: number;
  merma: number;
  faltoAlContar: number;
  comisionDeServicios: number;
  gastos: number;
  gastosGenerales: number;
  loQueQuedo: number;
  productosSinCosto: number;
  vendidoSinCosto: number;
  /** La mercadería anotada en Gastos: se dice aparte y no se resta. */
  gastosDeMercaderia: number;
}

export function loQueQuedo(p: PartesDelPeriodo): LoQueQuedo {
  const ventasNetas = p.netoVendido - p.netoDevuelto;
  const costoDeLoVendido = p.costoVendido - p.costoDevuelto;
  return {
    ventasNetas,
    costoDeLoVendido,
    merma: p.merma,
    faltoAlContar: p.faltoAlContar,
    comisionDeServicios: p.comisionDeServicios,
    gastos: p.gastos,
    gastosGenerales: p.gastosGenerales,
    loQueQuedo: ventasNetas + p.comisionDeServicios - costoDeLoVendido - p.merma - p.faltoAlContar - p.gastos,
    productosSinCosto: p.productosSinCosto,
    vendidoSinCosto: p.vendidoSinCosto,
    gastosDeMercaderia: p.gastosDeMercaderia,
  };
}
