/**
 * LAS VENTAS AL CONTADO QUE SE EMITIERON Y CUYO COBRO NUNCA ENTRÓ (28-11-2026).
 *
 * Vender y cobrar son dos pedidos distintos: si el segundo se pierde (el wifi
 * se corta, el navegador se cierra, la respuesta de la emisión no llega y el
 * cajero arma otra venta), la boleta queda emitida ante el SII, el stock
 * descontado y la plata fuera de la caja. Hasta hoy eso solo lo sabía el
 * navegador que vendió, y "Ya estaba cobrada" lo borraba sin rastro. La
 * revisión del 28-11 encontró así 23 ventas por $70.441 en producción,
 * escondidas en la cuenta de Consumidor final.
 *
 * Esto es lo que sabe el SERVIDOR: la venta cargó su total en la cuenta
 * corriente del cliente al emitirse, y los cobros pagados imputados a ella no
 * alcanzan a cubrirlo.
 */
export interface VentaSinCobro {
  ventaId: string;
  tipoDocumento: string;
  correlativo: number | null;
  folio: number | null;
  fecha: Date;
  sucursalId: string;
  clienteId: string;
  /** Quién la vendió (su nombre en el negocio). `null` en ventas sin usuario. */
  vendedor: string | null;
  /** Lo que la venta cargó al emitirse. */
  total: number;
  /**
   * Lo que ya entró: en cobros pagados y, desde el 29-11, lo que un
   * administrador dejó como cobrado en su día.
   */
  cobrado: number;
  /** `total - cobrado`, siempre mayor que cero. */
  pendiente: number;
  /** Se emitió con la caja de su local abierta: es del turno que se va a cerrar. */
  delTurnoAbierto: boolean;
  /**
   * La constancia de un administrador de que no se cobró y se anula con nota
   * de crédito. Mientras la nota no se emita, la venta sigue en la lista, pero
   * ya no se espera su plata en el cierre.
   */
  seAnula: { por: string | null; el: Date; motivo: string } | null;
}

/**
 * LA REFERENCIA DEL ABONO "SE COBRÓ EN SU DÍA" (29-11-2026), en la cuenta
 * corriente del cliente de la venta: `en-su-dia:{ventaId}`. Es lo que la
 * bandeja y el saldo pendiente de cada venta descuentan como ya cobrado, y lo
 * que hace que la misma venta no se salde dos veces (la referencia es única por
 * cuenta).
 */
export const PREFIJO_COBRADA_EN_SU_DIA = 'en-su-dia:';

export function referenciaCobradaEnSuDia(ventaId: string): string {
  return `${PREFIJO_COBRADA_EN_SU_DIA}${ventaId}`;
}

export interface BandejaDeVentasSinCobro {
  ventas: VentaSinCobro[];
  /** Cuántas esperan cobro, sin las que ya tienen constancia de anulación. */
  cantidad: number;
  /** Cuánta plata esperan, sin las que ya tienen constancia de anulación. */
  pendiente: number;
}

/** Lo que frena el cierre: las ventas del turno que esperan cobro (sin las que ya se dejaron para anular). */
export interface SinCobroDelTurno {
  cantidad: number;
  pendiente: number;
}

export abstract class VentasSinCobroPort {
  /** Las del negocio, filtradas por el local de la sesión (todas en el consolidado), las más nuevas primero. */
  abstract listar(): Promise<BandejaDeVentasSinCobro>;

  /** Esa venta, si es del local de la sesión y todavía le falta plata. */
  abstract buscar(ventaId: string): Promise<VentaSinCobro | null>;

  /**
   * Las de ese turno (todavía abierto) que esperan cobro, en el local del
   * turno y no en el de la sesión. Es lo que revisa el cierre de caja.
   */
  abstract delTurno(cierreId: string): Promise<SinCobroDelTurno>;
}
