export interface EstadoDelCupo {
  /** `true` si esta venta a crédito se puede emitir. */
  permitido: boolean;
  /** Lo que el cliente ya debe hoy. */
  deuda: number;
  /** El tope que le puso el negocio, o `null` si no tiene. */
  tope: number | null;
  /** Qué decirle al que está atendiendo, en su idioma. */
  mensaje: string;
  /**
   * El negocio tiene Fiado apagado (o fuera de su plan): no se le fía a nadie
   * (#79 de la lista del 29-11-2026). Sin esto, el tope decide como siempre.
   */
  fiadoApagado?: boolean;
}

/**
 * "YA TE DEBE MUCHO".
 *
 * Es la conversación que el almacenero tiene todas las semanas y que el sistema
 * no ayudaba a tener: la deuda se veía en una pantalla aparte, pero al fiar no
 * frenaba nada, así que el número crecía hasta que era tarde para cobrarlo.
 *
 * Es un puerto y no una llamada a tesorería por la razón de siempre: ventas no
 * depende de tesorería, depende de un contrato.
 */
export abstract class CupoDeFiadoPort {
  /**
   * ¿Se le puede fiar ESTE monto a este cliente?
   *
   * Devuelve el estado completo y no un booleano: el que atiende necesita
   * saber cuánto debe y cuánto era el tope para decidir, y "no se puede" a
   * secas obliga a ir a buscar el dato a otra pantalla con el cliente adelante.
   *
   * `comprobanteId` NO es informativo: verificar ESCRIBE una reserva de cupo, y
   * sin saber de qué venta es, el reintento de una emisión (el doble Cobrar del
   * mostrador) dejaba una segunda reserva que ningún cargo iba a consumir —o
   * rebotaba con "tope superado" pidiendo un número que ya salió impreso—. Con
   * el id, el reintento reencuentra su propia reserva y contesta lo mismo.
   */
  abstract verificar(clienteId: string, monto: number, comprobanteId: string): Promise<EstadoDelCupo>;

  /**
   * ¿LA PERSONA DE LA SESIÓN PUEDE FIAR? (recorrido del día completo, 02-12-2026)
   *
   * Que el negocio tenga Fiado no basta: la persona tiene que tener el módulo
   * (`cuenta_corriente`), o ser administradora, lo mismo que pide el candado
   * de módulos para abrir la libreta. Sin sesión (un proceso automático) o sin
   * saber, que sí: decide como siempre. Opcional para los dobles de prueba.
   */
  laPersonaPuedeFiar?(): Promise<boolean>;
}
