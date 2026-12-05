export interface SalidaDeInsumo {
  insumoId: string;
  cantidad: number;
  /**
   * Referencia única del descuento (`receta:{lineaId}:{insumoId}`).
   *
   * La usa el inventario para ser idempotente: si el mismo descuento llega dos
   * veces —un reintento, un evento reentregado—, el segundo no duplica la
   * salida. Sin esto, un doble toque en "Listo" descontaría los insumos dos
   * veces y el stock quedaría mintiendo hasta el próximo inventario a mano.
   */
  referencia: string;
}

/**
 * El descuento de insumos, visto desde el salón.
 *
 * Es un puerto y no una llamada al inventario por la razón de siempre: el salón
 * no depende del inventario, depende de un contrato.
 */
export abstract class DescontarInsumoPort {
  abstract descontar(salidas: SalidaDeInsumo[]): Promise<void>;
}
