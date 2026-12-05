/**
 * Qué de esta factura entró de verdad al inventario, visto desde compras.
 *
 * Existe porque cargar una factura y que la mercadería entre son dos cosas
 * distintas, y hasta ahora la segunda pasaba en silencio: si el producto de un
 * renglón no tenía ficha de stock, el ingreso anotaba una advertencia en el log
 * del servidor y seguía con el renglón siguiente. La factura quedaba cargada,
 * con su total y su deuda al proveedor, y esa mercadería nunca entró.
 *
 * SE PREGUNTA, NO SE GUARDA. La respuesta sale del kardex, que es donde la
 * mercadería está o no está. Guardar en otra tabla "qué entró" crearía una
 * segunda verdad que puede desviarse de la primera, y la pregunta del
 * comerciante es justamente si puede confiar en lo que ve.
 *
 * Es un puerto y no una llamada al inventario por la razón de siempre: compras
 * no depende del inventario, depende de un contrato.
 */
export abstract class RecepcionDeMercaderiaPort {
  /**
   * Cuánto entró al stock por cada línea, indexado por su posición en la
   * factura. La línea que no entró simplemente no viene en el mapa.
   */
  abstract loQueEntro(facturaId: string, cantidadDeLineas: number): Promise<Map<number, number>>;

  /**
   * De los productos pedidos, los que HOY llevan existencias propias.
   *
   * Sirve para decir POR QUÉ no entró una línea en el idioma del negocio: el
   * producto que no lleva existencias es el que arma la cocina, y ahí lo que
   * baja son sus insumos por la receta. Es un caso real y no un error: la salsa
   * que a veces se prepara y a veces se compra hecha.
   */
  abstract losQueLlevanExistencias(productoIds: string[]): Promise<Set<string>>;

  /**
   * Vuelve a intentar meter esa línea al inventario.
   *
   * Existe porque el motivo por el que una línea no entró casi siempre se
   * arregla en otra pantalla: al producto le sacan la marca "lo arma la
   * cocina" y su ficha se abre sola. Pero el evento de la compra ya pasó y no
   * vuelve, así que sin esto habría que anular la factura y rehacerla entera
   * para meter un renglón.
   *
   * Usa LA MISMA referencia que el ingreso original, así que es idempotente:
   * pedirlo dos veces, o pedirlo sobre algo que ya había entrado, no duplica
   * nada. Devuelve si la mercadería quedó adentro.
   */
  abstract intentarIngresar(input: {
    facturaId: string;
    indice: number;
    productoId: string;
    cantidad: number;
    enBultos: boolean;
    /** En qué presentación viene (la caja de 24). */
    presentacionId?: string | null;
    /** Lo que se tiró al abrir el cajón, en unidades de venta. */
    descartado: number;
    /**
     * El precio de la factura, neto y en la misma unidad que `cantidad`.
     *
     * Va también acá y no solo en el ingreso original porque este ES el
     * segundo camino por el que la mercadería de una compra entra al stock.
     * Sin él, la línea que entra por reintento sube el stock y deja el costo
     * quieto: el mismo silencio que este trabajo vino a sacar.
     */
    precioUnitarioNeto: number;
  }): Promise<boolean>;
}
