export interface AplicarCobroInput {
  cobroId: string;
  clienteId: string;
  cuentaDestinoId: string;
  /** Total del cobro en CLP. */
  monto: number;
  /**
   * OPCIONAL desde que cobrar la libreta pasa por acá: el pago del fiado puede
   * venir sin medio declarado (cuenta elegida a mano) y el arqueo ya trata el
   * movimiento sin medio como efectivo histórico (RN-23).
   */
  medioPago?: string;
  concepto: string;
  /**
   * Código de origen del abono en el kardex del cliente ('cobro' por defecto).
   * Cobrar la libreta pasa 'ajuste': ese abono no nace de un agregado Cobro y
   * el kardex tiene que decir la verdad sobre de dónde salió.
   */
  origen?: string;
  /**
   * Cuándo entró la plata: la `fecha_pago` del cobro. El movimiento de la caja
   * queda a esa hora y no a la que corre el buzón, que puede ser bastante
   * después (o caer al otro lado del cierre). Sin esto, ahora.
   */
  fecha?: Date;
}

export interface RevertirCobroInput {
  cobroId: string;
  clienteId: string;
  cuentaDestinoId: string;
  /** Total del cobro anulado en CLP (positivo: la implementación debita). */
  monto: number;
  concepto: string;
}

/**
 * NO existe `cuenta-no-encontrada`: una cuenta destino que no existe o está
 * apagada no es un resultado, es un fallo que ningún reintento arregla. La
 * implementación lanza la excepción de negocio con `ErrorDefinitivoDeEvento`
 * en la cadena de `cause`, para que el buzón fracase la fila de inmediato y
 * avise, en vez de reintentar cada hora para siempre (el mecanismo exacto del
 * incidente del 23-08: 15 cobros por $53.391 "pagados" sin caja que los
 * recibiera, y nadie enterado).
 */
export type ResultadoAplicarCobro =
  | { estado: 'aplicado' }
  | { estado: 'ya-aplicado' };

/**
 * Aplica un cobro a la caja Y a la cuenta corriente del cliente COMO UNA SOLA
 * OPERACIÓN.
 *
 * Existe como puerto porque la garantía es de la base de datos (una
 * transacción), no del dominio: `AplicarCobroAtomicoStore` la cumple contra
 * Postgres, y los tests unitarios usan un doble que hace las dos cosas en
 * secuencia — en memoria no hay atomicidad que probar, y la de verdad se
 * verifica en e2e.
 *
 * POR QUÉ NO SON DOS LLAMADAS: la caja se acreditaba, el abono a la cuenta
 * corriente fallaba, y el reintento hacía no-op en la caja y volvía a fallar en
 * la cuenta, para siempre. La plata entraba y la deuda del cliente nunca
 * bajaba.
 */
export abstract class AplicarCobroPort {
  abstract aplicar(input: AplicarCobroInput): Promise<ResultadoAplicarCobro>;

  /**
   * EL ESPEJO DE LA IDA: la anulación debita la caja Y vuelve a cargar la
   * deuda del cliente como UNA sola operación.
   *
   * El camino de ida se arregló con `aplicar` y la vuelta quedó como estaba:
   * dos transacciones separadas (primero la caja, después la cta cte), así
   * que un despliegue en el medio —o un cliente sin cuenta corriente— dejaba
   * la caja más pobre y al deudor desaparecido, sin nada en pantalla que
   * explicara ninguna de las dos cosas.
   *
   * Además REPARA la mitad que falte: si una anulación vieja quedó a medias
   * (caja debitada, deuda sin volver), la reentrega del evento completa solo
   * el lado pendiente en vez de hacer no-op y dar el estado torcido por bueno.
   */
  abstract revertir(input: RevertirCobroInput): Promise<ResultadoAplicarCobro>;
}
