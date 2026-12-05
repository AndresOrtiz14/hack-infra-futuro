/**
 * Cuánta plata se le devolvió a cada venta con notas de crédito.
 *
 * En lote: el listado trae muchas filas y preguntar por cada una sería una
 * consulta por renglón.
 */
export abstract class AcreditadoVentaPort {
  /** `ventaId → pesos devueltos`. La venta sin devoluciones no aparece. */
  abstract porVenta(ventaIds: readonly string[]): Promise<Map<string, number>>;
}
