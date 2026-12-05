/**
 * Cuánta plata se le imputó YA a cada venta, en cobros pagados.
 *
 * Es el hermano sincrónico de `SaldoPendienteVentaPort`: aquel calcula
 * "cargado − imputado" y deja fuera del mapa a las ventas SIN cargo en cuenta
 * corriente, que es lo correcto para validar un cobro entrante pero inservible
 * para el salón — una boleta de mostrador al consumidor final no deja cargo
 * ninguno, así que ahí ese puerto no puede afirmar nada.
 *
 * El salón necesita otra pregunta, y una que se pueda contestar en el acto:
 * "¿a esta venta le falta plata?". Las imputaciones las escribe el propio
 * registro del cobro, en la misma transacción, así que compararlas contra el
 * total del documento distingue sin ambigüedad el cobro que se cortó a la
 * mitad —documento emitido, plata sin registrar— de la mesa que ya se pagó
 * entera.
 */
export abstract class CobradoPorVentaPort {
  /** Imputado por venta, en CLP. Una venta sin ningún cobro pagado no aparece en el mapa. */
  abstract cobradoPorVenta(ventaIds: string[]): Promise<Map<string, number>>;
}
