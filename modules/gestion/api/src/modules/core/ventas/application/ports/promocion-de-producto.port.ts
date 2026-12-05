export interface LineaParaPromocionar {
  productoId: string | null;
  cantidad: number;
  /**
   * Precio de góndola por unidad, IVA incluido. Puede traer decimales: el
   * renglón con redondeo (el six-pack que no divide exacto) se valoriza a lo
   * que de verdad vale cada unidad.
   */
  precioUnitarioBruto: number | null;
  /** `true` si el cajero le escribió una rebaja a mano a esta línea. */
  tieneRebajaManual: boolean;
}

export interface RebajaDeLinea {
  /** Posición de la línea en el documento. */
  indice: number;
  /** Cuánto se rebaja de esa línea, en pesos brutos. */
  descuento: number;
  /** Lo que ve el cliente en el ticket: "Llevando 3, $1.000". */
  nombre: string;
}

/**
 * Qué promociones le corresponden a UN CARRITO.
 *
 * MIRA EL CARRITO ENTERO Y NO LÍNEA POR LÍNEA, y esa es toda la diferencia: un
 * combo de botillería cruza productos distintos ("6 cervezas y el hielo,
 * $12.000") y no hay forma de armarlo mirando una línea a la vez.
 *
 * Es un puerto y no una llamada a catálogo por la razón de siempre: ventas no
 * depende de catálogo, depende de un contrato.
 *
 * EL CÁLCULO LO HACE EL SERVIDOR, no la pantalla. Si el descuento lo calculara
 * el navegador, cualquiera con la consola abierta podría mandar la rebaja que
 * quisiera, y una versión vieja del front en un computador del local seguiría
 * aplicando la promo del mes pasado sin que nadie se entere.
 */
export abstract class PromocionDeProductoPort {
  /**
   * Las rebajas que le tocan a ese carrito. Solo las líneas que rebajan algo.
   *
   * Las líneas con rebaja escrita a mano no se tocan: es una decisión de una
   * persona sobre esa venta y el sistema no la discute.
   *
   * `vigentesEl` es el momento con que se juzga si una promo corre (ahora, si
   * no se dice). Solo lo pasa la venta de la caja instalada, con su hora ya
   * corregida por el servidor.
   *
   * Con `todas`, la cuenta se hace con TODAS las promos que el negocio tiene
   * cargadas, prendidas o apagadas y de cualquier fecha (28-11-2026). Solo la
   * usa la venta de la caja que ya se cobró con otro total, para saber hasta
   * dónde esa diferencia se explica con alguna promo del negocio.
   */
  abstract rebajasPara(
    lineas: LineaParaPromocionar[],
    vigentesEl?: Date,
    opciones?: { todas?: boolean },
  ): Promise<RebajaDeLinea[]>;
}
