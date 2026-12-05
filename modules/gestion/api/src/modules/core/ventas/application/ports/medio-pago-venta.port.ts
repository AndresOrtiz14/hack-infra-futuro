/**
 * Con qué se pagó una venta. Vive en tesorería, así que ventas lo pide por
 * puerto, igual que el emisor y los datos fiscales del receptor.
 *
 * OJO con la distinción, que se confunde fácil: la `formaPago` del comprobante
 * es un dato FISCAL del DTE (contado, crédito, sin costo); esto es el medio real
 * con el que entró la plata (efectivo, débito, transferencia).
 */
export interface TarjetaDelPago {
  marca: string | null;
  ultimos4: string | null;
  autorizacion: string | null;
}

export abstract class MedioPagoVentaPort {
  /** `null` si la venta todavía no tiene un cobro pagado. */
  abstract medioDe(ventaId: string): Promise<string | null>;

  /**
   * Con qué tarjeta se pagó, si el cobro pasó por la máquina integrada. `null`
   * en el cobro digitado a mano. Por defecto no lo sabe: así un puerto armado
   * a mano en una prueba sigue sirviendo.
   */
  tarjetaDe(_ventaId: string): Promise<TarjetaDelPago | null> {
    return Promise.resolve(null);
  }
}
