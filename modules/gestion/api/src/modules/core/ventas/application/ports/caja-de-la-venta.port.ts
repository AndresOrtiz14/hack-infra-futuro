/** Un pago de la venta de la caja, ya listo para entrar como cobro. */
export interface CobroDeLaCaja {
  ventaId: string;
  clienteId: string;
  monto: number;
  medioPago: string;
  /** Sin cuenta, tesorería resuelve la del medio en el local, como en el mostrador. */
  cuentaDestinoId?: string;
  /** La misma clave dos veces es UN cobro: el reintento de la caja no cobra de nuevo. */
  claveIdempotencia: string;
  /** La fecha del cobro y la hora en que entró la plata: la hora real de la venta. */
  pagadoEn: Date;
}

/** Las monedas del redondeo del efectivo, que van a la caja del local. */
export interface RedondeoDeLaCaja {
  /** Entre -5 y 5, distinto de 0. */
  delta: number;
  concepto: string;
  /** La misma referencia dos veces es UN redondeo. */
  referenciaId: string;
  fecha: Date;
}

/**
 * La plata de la venta de la caja instalada, vista desde ventas. Vive en
 * tesorería, así que se pide por puerto, igual que la caja del encargo.
 */
export abstract class CajaDeLaVentaPort {
  /**
   * Lanza si alguno de esos medios no tiene a qué cuenta ir en este local, o
   * si hay redondeo y el efectivo no va a una caja. Se pregunta ANTES de
   * emitir: una boleta que ya tomó número no se deshace, y dejarla emitida con
   * la plata sin entrar es justo lo que esta venta en una sola llamada evita.
   */
  abstract comprobarCuentas(medios: string[], conRedondeo: boolean): Promise<void>;

  abstract registrarCobro(cobro: CobroDeLaCaja): Promise<void>;

  /** En la cuenta que tesorería resuelve para el efectivo en el local. */
  abstract anotarRedondeo(redondeo: RedondeoDeLaCaja): Promise<void>;
}
