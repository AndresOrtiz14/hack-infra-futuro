/**
 * QUÉ PRODUCTOS VAN SIN IVA, para la guía de despacho (24-10-2026).
 *
 * El despacho guarda sus renglones sin la tasa del producto: la factura la
 * toma del catálogo al facturar, y la guía salía siempre con IVA, aunque fuera
 * de huevos. Esto le pregunta al catálogo lo mismo que pregunta la factura.
 */
export abstract class ExencionDeLosProductosPort {
  /** De esos productos, los que van exentos. Los que no existen no vienen. */
  abstract exentos(productoIds: string[]): Promise<Set<string>>;
}
