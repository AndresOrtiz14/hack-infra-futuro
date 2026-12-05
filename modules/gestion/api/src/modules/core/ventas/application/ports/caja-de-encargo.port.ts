/**
 * La plata del encargo, vista desde ventas.
 *
 * Dos operaciones distintas a propósito: la SEÑA es plata que entra sin una
 * venta detrás (todavía no hay documento), y el COBRO del retiro se imputa a la
 * venta que acaba de salir. Mezclarlas dejaría la venta con una deuda fantasma
 * o la caja con plata contada dos veces.
 */
export abstract class CajaDeEncargoPort {
  abstract registrarMovimiento(input: {
    /** Opcional desde C1: sin cuenta, se resuelve desde el medio. */
    cuentaId?: string;
    delta: number;
    concepto: string;
    medioPago?: string;
    referenciaId?: string;
    /**
     * En qué local se mueve (24-10-2026). Sin esto, en el de la sesión. La
     * devolución del abono sale de la caja del local del encargo, aunque se
     * anule parado en "Todos los locales".
     */
    sucursalId?: string;
  }): Promise<void>;

  /**
   * Lanza si alguno de esos medios no tiene a qué cuenta ir en ese local (el
   * mismo error que daría moverla). Se pregunta ANTES de anular, para no dejar
   * el encargo anulado con la plata sin salir. Opcional: sin esto, no se
   * comprueba nada antes.
   *
   * `cuentaIds`: las cuentas que la pantalla eligió a mano. Lanza si alguna no
   * existe, está desactivada o no es del negocio ni de ese local, el mismo
   * error que daría cobrar en ella.
   */
  comprobarCuentas?(medios: string[], sucursalId?: string, cuentaIds?: string[]): Promise<void>;

  abstract registrarCobro(input: {
    ventaId: string;
    clienteId: string;
    monto: number;
    medioPago: string;
    /** Opcional desde C1: sin cuenta, se resuelve desde el medio. */
    cuentaId?: string;
    /** La misma clave dos veces es UN cobro: el reintento del retiro no cobra de nuevo. */
    claveIdempotencia?: string;
  }): Promise<void>;
}
