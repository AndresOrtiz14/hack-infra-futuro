/** Un renglón de la guía, como salió en el camión. */
export interface RenglonDeLaGuia {
  /** `null` en un renglón escrito a mano. */
  productoId: string | null;
  cantidad: number;
  /** El precio por unidad con IVA que se le prometió al cliente; `null` si salió sin valorizar. */
  precioUnitarioBruto: number | null;
}

/** La guía de despacho que una venta dice facturar. */
export interface GuiaDeOrigen {
  id: string;
  clienteId: string;
  /** 'borrador', 'emitido', 'facturado' o 'anulado'. Solo la 'emitido' está por facturar. */
  estado: string;
  renglones: RenglonDeLaGuia[];
}

/**
 * LA GUÍA QUE FACTURA UNA VENTA (revisión del 28-11-2026, #56 y #57).
 *
 * Una venta que dice venir de una guía no descuenta stock (ya salió con la
 * guía) y no compara sus precios con la lista (cobra los de la guía). Sin
 * revisar la guía, cualquiera facturaba a cualquier precio sin descontar nada,
 * y la misma guía se podía facturar dos veces.
 *
 * Puerto: ventas no depende de despacho, depende de un contrato.
 */
export abstract class GuiaDeOrigenPort {
  /** La guía de este negocio con ese id, o `null` si no hay ninguna. */
  abstract buscar(remitoId: string): Promise<GuiaDeOrigen | null>;
  /**
   * La venta de este negocio que ya factura esa guía y sigue viva (borrador,
   * emitida o congelada), o `null`. Una anulada o rechazada por el SII no
   * cuenta: la guía se puede volver a facturar.
   */
  abstract ventaQueYaLaFactura(remitoId: string): Promise<string | null>;
}
