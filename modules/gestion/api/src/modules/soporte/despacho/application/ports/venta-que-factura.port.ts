/** Lo que despacho necesita saber de la venta que dice facturar una guía. */
export interface VentaQueFactura {
  /** La guía que la venta dice facturar; `null` en una venta de mostrador. */
  remitoOrigenId: string | null;
  clienteId: string;
  /** 'borrador', 'emitida', 'congelada', 'anulada' o 'rechazada'. */
  estado: string;
}

/**
 * LA VENTA CON QUE SE MARCA FACTURADA UNA GUÍA (revisión del 28-11-2026, #57).
 *
 * Marcar la guía como facturada la saca de "Por facturar" para siempre. El
 * servidor aceptaba cualquier `ventaId`, aunque no existiera: una guía quedaba
 * facturada sin factura, y la mercadería que salió nunca se cobraba.
 *
 * Puerto: despacho no depende de ventas, depende de un contrato.
 */
export abstract class VentaQueFacturaPort {
  /** La venta de este negocio con ese id, o `null` si no hay ninguna. */
  abstract buscar(ventaId: string): Promise<VentaQueFactura | null>;
}
