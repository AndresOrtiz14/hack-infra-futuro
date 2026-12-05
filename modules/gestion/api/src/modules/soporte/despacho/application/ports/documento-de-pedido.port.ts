export interface ItemParaDocumentar {
  productoId: string | null;
  descripcion: string;
  cantidad: number;
  /** Precio final por unidad, IVA incluido. */
  precioUnitario: number;
  /** '19' afecto, '0' exento: la del producto. Sin producto (renglón libre), afecto. */
  tasaIva?: string;
}

export interface VentaDelPedido {
  ventaId: string;
  total: number;
}

/**
 * El documento que respalda un pedido entregado, visto desde despacho.
 *
 * Es un puerto y no una llamada a ventas por la razón de siempre: despacho no
 * depende de ventas, depende de un contrato.
 */
export abstract class DocumentoDePedidoPort {
  /**
   * Emite la venta de un pedido entregado. Descuenta stock, como cualquier
   * venta, y entra al libro que se le manda al contador.
   */
  abstract emitirVenta(input: {
    clienteId: string;
    items: ItemParaDocumentar[];
    /**
     * Una boleta por pedido: con la misma clave, la segunda llamada devuelve
     * la venta de la primera en vez de emitir otra.
     */
    clave?: string;
    /**
     * QUEDÓ FIADA (29-11-2026): la venta sale a crédito, a la cuenta del
     * cliente del pedido, y pasa por su tope de fiado como en Vender. Sin
     * esto, al contado: el cobro de la puerta se imputa al rendir.
     */
    fiado?: boolean;
  }): Promise<VentaDelPedido>;

  /**
   * Registra la plata que entró por esa venta.
   *
   * Se llama al RENDIR, no al cobrar en la puerta: mientras el camión está
   * afuera la plata está en el bolsillo del repartidor, y decir que está en la
   * caja sería mentirle al arqueo de quien la cuenta esa tarde.
   *
   * Contesta cuánto quedó imputado a la venta: hasta lo que vale, y nada si no
   * es una venta (la guía del circuito con guía). El resto lo mete a la caja
   * quien llama, suelto.
   */
  abstract registrarCobro(input: {
    ventaId: string;
    clienteId: string;
    monto: number;
    medioPago: string;
    /** Opcional desde C1: sin cuenta, se resuelve desde el medio. */
    cuentaId?: string;
    /** La misma clave dos veces es UN cobro: el reintento del cierre no cobra de nuevo. */
    clave?: string;
  }): Promise<{ imputado: number }>;
}
