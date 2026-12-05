/**
 * Un cobro de tarjeta del turno, para mirarlo al lado del voucher (C3-RF2).
 * Los anulados vienen marcados, no escondidos: son parte de la historia del
 * turno y de la explicación de un descuadre.
 */
export interface CobroDeTarjetaDelTurno {
  cobroId: string;
  /** ISO. La hora en que se pagó (`fecha_pago`). */
  fecha: string;
  monto: number;
  medio: 'debito' | 'credito';
  /** El documento de la venta imputada ("Boleta 123"), si se pudo resolver. */
  documento: string | null;
  /** Quién cobró (nombre), si se sabe. */
  cobradoPor: string | null;
  anulado: boolean;
  /**
   * Una devolución a la tarjeta (nota de crédito o venta anulada), no un cobro:
   * `monto` viene en negativo. La máquina la descuenta del voucher (S61). Un
   * cobro no lo trae.
   */
  devolucion?: boolean;
}

/**
 * Puerto de LECTURA de los cobros de tarjeta de un turno. Es una ventana viva
 * (C3-RN4): se calcula por consulta cada vez, así una anulación posterior se
 * refleja. Lo congelado es la línea del cierre; esto es para investigar.
 */
export abstract class CobrosDeTarjetaDelTurnoPort {
  abstract listar(params: { desde: Date; hasta: Date; sucursalId: string | null }): Promise<CobroDeTarjetaDelTurno[]>;
}
