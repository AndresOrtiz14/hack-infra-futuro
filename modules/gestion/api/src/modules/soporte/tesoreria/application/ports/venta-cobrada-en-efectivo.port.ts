/**
 * ¿ESTA VENTA SE COBRÓ EN EFECTIVO? (auditoría del 12-11)
 *
 * El redondeo de las monedas existe solo porque una venta se pagó en efectivo.
 * El cajero lo anotaba de a $5 con una referencia inventada cada vez, sin venta
 * detrás: dos mil veces eran $10.000 menos esperados en el cajón.
 */
export abstract class VentaCobradaEnEfectivoPort {
  /** `true` si la venta tiene un cobro pagado en efectivo en este negocio. */
  abstract cobradaEnEfectivo(ventaId: string): Promise<boolean>;
}
