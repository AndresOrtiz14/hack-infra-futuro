/**
 * Cómo se compra un producto, visto desde inventario.
 *
 * Existe para que la carga de mercadería pueda recibirse EN BULTOS ("entraron 2
 * sacos") y convertirse a la unidad de venta una sola vez, del lado del
 * servidor. Hacer la cuenta en el navegador sería poner una regla de negocio en
 * la pantalla, y este sistema ya movió los reportes al backend justamente por
 * eso.
 *
 * Es un puerto y no una llamada a catálogo por la razón de siempre: inventario
 * no depende de catálogo, depende de un contrato.
 */
export abstract class PresentacionProductoPort {
  /**
   * Cuántas unidades de VENTA entran con esa cantidad de bultos.
   *
   * Si el producto no se fracciona devuelve la cantidad tal cual, así quien
   * carga no tiene que preguntar antes si este producto es especial. Con
   * `presentacionId`, convierte con ESA presentación (diez cajas de 24 son 240
   * latas); sin él, con la de compra de siempre.
   */
  abstract unidadesDeBultos(productoId: string, bultos: number, presentacionId?: string | null): Promise<number>;
}
