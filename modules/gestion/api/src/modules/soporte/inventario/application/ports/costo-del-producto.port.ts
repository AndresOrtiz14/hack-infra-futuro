/**
 * El costo del producto, visto desde inventario.
 *
 * Existe porque el promedio ponderado necesita dos datos que viven en módulos
 * distintos: el SALDO PREVIO, que solo conoce inventario, y el COSTO ACTUAL,
 * que es del catálogo. Inventario empuja lo suyo y el catálogo hace la cuenta.
 *
 * SE LLAMA DESPUÉS DEL COMMIT, NUNCA DENTRO DEL LOCK DEL STOCK. El repositorio
 * de productos abre su propia transacción, así que llamarlo mientras la fila de
 * `inventario_stocks` está tomada con FOR UPDATE sería una segunda conexión
 * esperando a la primera. El contrato de `aplicar` ya lo prohíbe por lo mismo.
 *
 * Es un puerto y no una llamada al catálogo por la razón de siempre:
 * inventario no depende del catálogo, depende de un contrato.
 */
export abstract class CostoDelProductoPort {
  /**
   * Si este negocio quiere que la compra le recalcule el costo.
   *
   * Hay negocios que lo administran a mano —le suman el flete, o lo dejan fijo
   * por temporada— y para esos una compra que les pisa el número es un estorbo.
   * Se pregunta ANTES de calcular nada: no tiene sentido hacer la cuenta para
   * después tirarla.
   */
  abstract loActualizaLaCompra(): Promise<boolean>;

  abstract ponderarPorCompra(input: {
    productoId: string;
    saldoPrevio: number;
    unidadesIngresadas: number;
    netoPagado: number;
    /**
     * La referencia de la entrada que dispara la ponderación: es su marca de
     * idempotencia del otro lado (el reintento no pondera dos veces).
     */
    referenciaId: string | null;
    /** La compra (por defecto) o el stock que entra al juntar dos fichas. */
    origen?: 'compra' | 'juntar';
  }): Promise<void>;

  /**
   * LA NOTA DE CRÉDITO DEL PROVEEDOR BAJA EL COSTO. Saca del promedio la plata
   * de la nota y, si se devolvió mercadería, esas unidades: costo nuevo =
   * (saldoAntes × costo − neto) / (saldoAntes − unidadesQueSalen). Una rebaja
   * de precio sin devolución se reparte entre las unidades de la factura que
   * corrige, y solo baja la parte de lo que queda (ver
   * `Producto.corregirCostoPorNotaDeCredito`).
   */
  abstract corregirPorNotaDeCredito(input: {
    productoId: string;
    /** Lo que había en el negocio entero antes de que saliera lo devuelto. */
    saldoAntes: number;
    unidadesQueSalen: number;
    /** La plata de la línea de la nota, neta. */
    netoDevuelto: number;
    /**
     * Sin devolución: cuántas unidades de este producto entraron con la factura
     * que corrige. `null` si no se sabe (la nota sin su factura).
     */
    unidadesDeLaFactura?: number | null;
    referenciaId: string;
  }): Promise<void>;
}
