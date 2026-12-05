/**
 * Quién hizo cada venta, ya traducido a un nombre que se pueda mostrar.
 *
 * En lote y no de a uno: el listado trae muchas filas y preguntar por cada una
 * sería una consulta por renglón.
 */
export abstract class VendedorVentaPort {
  /** `ventaId → nombre`. La venta sin autor (cron, importación) no aparece. */
  abstract nombresPorVenta(ventaIds: readonly string[]): Promise<Map<string, string>>;
}
