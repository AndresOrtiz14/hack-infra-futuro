/**
 * LA TOMA DE INVENTARIO: LO CONTADO VALE PARA EL MOMENTO EN QUE SE CONTÓ.
 *
 * El reconteo de siempre fijaba el número al GUARDAR. En un minimarket que
 * cuenta con la caja abierta eso borra lo vendido entre que se contó y que se
 * guardó: contaste 10 Coca a las 9:00, a las 9:40 se vendieron 3 y guardas a
 * las 10:00 con un 10 que ya no es verdad. El stock queda en 10 cuando en el
 * estante hay 7, y esas 3 se venden "dos veces".
 *
 * La regla: lo contado se compara con lo que el sistema tenía EN ESE MOMENTO, y
 * lo que se corrige es la DIFERENCIA. Lo que pasó después (ventas, llegadas) se
 * queda donde está. En el ejemplo: a las 9:00 el sistema decía 12, contaste 10,
 * faltan 2; a las 10:00 el sistema dice 9 y queda en 7, que es lo que hay.
 *
 * Esto es cálculo puro: el repositorio lee el kardex bajo el candado de la
 * ficha y le pasa los movimientos.
 */

/** Lo que este cálculo necesita de un movimiento del kardex. */
export interface MovimientoParaElConteo {
  tipo: string;
  /** Magnitud, siempre positiva: el signo lo da el tipo. */
  cantidad: number;
  /** El saldo que quedó después del movimiento. */
  cantidadResultante: number;
}

/**
 * Cuánto se movió el stock DESPUÉS del momento del conteo, con signo.
 *
 * - La entrada suma y la salida resta, con su cantidad.
 * - El ajuste guarda la diferencia SIN signo (recontar de 12 a 10 se guarda
 *   "2, quedó 10"), así que su sentido sale de lo que había justo antes: el
 *   saldo del movimiento anterior. Para el primero después del conteo, el
 *   anterior es el último de antes del conteo.
 * - Un ajuste sin nada antes en el kardex no se puede leer y no se cuenta: es
 *   una ficha sin historia, y ahí el conteo se aplica como el reconteo de
 *   siempre.
 *
 * `posteriores` va en orden de llegada, del más viejo al más nuevo.
 */
export function movidoDespuesDelConteo(
  anterior: MovimientoParaElConteo | null,
  posteriores: readonly MovimientoParaElConteo[],
): number {
  let movido = 0;
  let previo = anterior;
  for (const m of posteriores) {
    if (m.tipo === 'entrada') movido += m.cantidad;
    else if (m.tipo === 'salida') movido -= m.cantidad;
    else if (previo !== null) movido += m.cantidadResultante - previo.cantidadResultante;
    previo = m;
  }
  return redondear(movido);
}

/**
 * Lo que el sistema tenía en el momento del conteo: el saldo de ahora menos lo
 * que se movió después.
 */
export function saldoAlMomentoDelConteo(
  saldoActual: number,
  anterior: MovimientoParaElConteo | null,
  posteriores: readonly MovimientoParaElConteo[],
): number {
  return redondear(saldoActual - movidoDespuesDelConteo(anterior, posteriores));
}

/**
 * Tres decimales, como guarda la base (`numeric(14,3)`). Sin esto 0,1 + 0,2
 * deja una "diferencia" de 0,00000000000000004 kg y el conteo anota un ajuste
 * que nadie hizo.
 */
export function redondear(n: number): number {
  return Math.round(n * 1000) / 1000;
}
