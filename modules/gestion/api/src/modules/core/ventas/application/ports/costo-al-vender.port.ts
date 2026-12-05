/**
 * Lo que le cuesta HOY al negocio cada uno de estos productos.
 *
 * Existe para congelar el costo en la línea al armar el documento. Hasta ahora
 * el margen de los reportes se calculaba contra el costo que el producto tiene
 * en el momento de MIRAR el reporte, así que una venta de marzo se medía contra
 * un costo de agosto: si el proveedor subió en el medio, marzo aparecía
 * perdiendo plata que en marzo se ganó.
 *
 * Es un puerto y no una llamada a catálogo por la razón de siempre: ventas no
 * depende de catálogo, depende de un contrato.
 */
export abstract class CostoAlVenderPort {
  /**
   * El costo en pesos de cada producto pedido. `null` para el que no lo tiene
   * cargado, que es distinto de cero: cero sería "regalado" y le mentiría al
   * margen. Los ids que no existen simplemente no vienen.
   */
  abstract costosDe(productoIds: string[]): Promise<Map<string, number | null>>;
}
