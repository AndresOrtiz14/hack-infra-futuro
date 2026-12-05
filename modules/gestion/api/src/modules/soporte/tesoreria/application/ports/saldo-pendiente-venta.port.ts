/**
 * Cuánto le queda por cobrar a cada venta, según el propio kardex de tesorería.
 *
 * Existe para no creerle al cliente HTTP: `POST /cobros` recibía `monto` y
 * `saldoPendiente` calculados en el navegador y los usaba tal cual, así que un
 * bug del front (o alguien con curl) podía imputar $50.000 a una venta de
 * $2.000, inflar la caja y dejarle al cliente un saldo a favor que nadie le
 * debe.
 */
export abstract class SaldoPendienteVentaPort {
  /**
   * Pendiente por venta, en CLP. Las ventas SIN cargo registrado no aparecen en
   * el mapa: de esas no se puede afirmar nada, y frenar el cobro por eso sería
   * peor que aceptarlo (la plata ya está sobre el mostrador).
   */
  abstract pendientePorVenta(ventaIds: string[]): Promise<Map<string, number>>;
}
