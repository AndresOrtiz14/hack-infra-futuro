/**
 * El folio que fiscal le asignó a cada venta al emitirla: el que lleva la
 * boleta impresa.
 *
 * No es `folio` de la venta, que recién se llena cuando el SII acepta el
 * documento. Hasta entonces este es el único número que coincide con el papel
 * que se llevó el cliente.
 *
 * En lote: el listado trae muchas filas y preguntar por cada una sería una
 * consulta por renglón.
 */
export abstract class FolioAsignadoVentaPort {
  /** `ventaId → folio`. La venta sin documento o sin folio no aparece. */
  abstract porVenta(ventaIds: readonly string[]): Promise<Map<string, number>>;
}
