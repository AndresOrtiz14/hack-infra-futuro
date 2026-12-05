/**
 * Lo que pasó en una cuenta desde que se abrió la caja, agregado y en CLP.
 *
 * Separa efectivo del resto porque el arqueo compara contra lo que hay EN EL
 * CAJÓN: una venta con débito sube el saldo de la cuenta pero no deja ningún
 * billete que contar, y meterla al esperado hacía dar faltante por definición.
 * El saldo inicial y los movimientos sin medio declarado (apertura, ajustes,
 * lo anterior a que existiera el dato) cuentan como efectivo.
 */
export interface ArqueoCalculado {
  /** Todo lo que entró, cualquier medio. */
  entradas: number;
  /** Todo lo que salió, cualquier medio. */
  salidas: number;
  /** Solo lo que entró en billetes (o sin medio declarado). */
  entradasEfectivo: number;
  /** Solo lo que salió en billetes (o sin medio declarado). */
  salidasEfectivo: number;
  /** Lo que entró por tarjeta o transferencia: plata que NO está en el cajón. */
  otrosMedios: number;
  /** Suma con signo de todos los movimientos del período (para reconstruir el saldo inicial de cierres viejos). */
  deltaTotal: number;
  /** Total vendido en el período, emitidas y congeladas, cualquier medio. */
  ventasDelDia: number;
  /**
   * C2: los cobros del turno por medio, desde los cobros (`tesoreria_cobros`)
   * y no desde el kardex de UNA cuenta. Es lo que hace que la tarjeta se
   * cuadre aunque haya entrado a "Transbank por cobrar" (C1) y no al cajón, y
   * que funcione en una instalación vieja con cobros a medio migrar. Solo
   * cobros pagados.
   */
  porMedio: CobradoPorMedio[];
  /**
   * C2: el detalle de los cobros del turno que NO son efectivo (uno por
   * cobro, con hora y monto), para que el cajero coteje las transferencias
   * contra los comprobantes y, en C3, la tarjeta contra el voucher.
   */
  detalle: CobroDelTurno[];
}

/** Un cobro del turno que no fue en efectivo, para cotejar. */
export interface CobroDelTurno {
  cobroId: string;
  medio: 'debito' | 'credito' | 'transferencia' | 'cheque';
  /** ISO. */
  fecha: string;
  monto: number;
}

/** Lo cobrado en el turno por un medio, sin importar a qué cuenta fue (C2-RN3). */
export interface CobradoPorMedio {
  medio: 'efectivo' | 'debito' | 'credito' | 'transferencia' | 'cheque';
  monto: number;
  cantidadDeCobros: number;
}

/**
 * Puerto del cuadre: cuánto se movió una cuenta desde `desde`. La
 * implementación lee el kardex de movimientos y el historial de ventas; acá
 * solo importa el resultado. Es la ÚNICA fuente del arqueo: la pantalla y el
 * cierre definitivo consumen este mismo número, así el descuadre que se graba
 * es el mismo que el cajero vio.
 *
 * `hasta` es el CORTE DE ARRIBA (exclusivo), y va SOLO en el cierre
 * definitivo: lo que entra después de ese instante cae entero del lado del
 * turno siguiente, en vez de colarse a medias en el resumen congelado. El
 * arqueo en vivo va sin corte (muestra hasta el último segundo). La
 * implementación además toma las consultas como UNA foto (transacción de
 * lectura repetible): el cierre es la foto de un instante, no de cuatro.
 */
export abstract class ArqueoDeCajaPort {
  /**
   * `corteDelLocal`: el del turno reabierto (ver `CierreCaja.corteDelLocal`);
   * las ventas y los cobros del local no cuentan después de esa hora.
   */
  abstract calcular(cuentaId: string, desde: Date, hasta?: Date | null, corteDelLocal?: Date | null): Promise<ArqueoCalculado>;
}
