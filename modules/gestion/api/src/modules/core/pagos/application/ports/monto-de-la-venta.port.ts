/** La venta que se va a cobrar, leída en el servidor. */
export interface VentaParaCobrar {
  /** El total a cobrar, en pesos. */
  monto: number;
  /** 'borrador' | 'emitida' | 'congelada' | 'rechazada' | 'anulada'. Solo el borrador se manda a la máquina. */
  estado: string;
  /** El local donde se hizo la venta. */
  sucursalId: string;
  /** 'boleta' | 'factura'... */
  tipoDocumento: string;
  /** El folio del papel: el asignado al emitir, o el del SII. `null` mientras no se emite. */
  folio: number | null;
}

/**
 * EL MONTO LO PONE EL SERVIDOR (§13.1, M0-RF3).
 *
 * La pantalla manda la venta, no cuánto cobrar: el monto se lee acá, de la
 * venta en borrador. Es de solo lectura; el cruce con el módulo de ventas vive
 * en `infrastructure/adapters`.
 */
export abstract class MontoDeLaVentaPort {
  abstract de(ventaId: string): Promise<VentaParaCobrar | null>;
}

/**
 * ¿La venta de un cobro aprobado quedó hecha? Emitida ya es hecha, aunque el
 * SII después la congele o la rechace: el documento existe y la plata tiene de
 * dónde colgarse. En borrador, anulada o borrada, la plata quedó sin venta.
 */
export function ventaQuedoHecha(estado: string | null | undefined): boolean {
  return estado === 'emitida' || estado === 'congelada' || estado === 'rechazada';
}
