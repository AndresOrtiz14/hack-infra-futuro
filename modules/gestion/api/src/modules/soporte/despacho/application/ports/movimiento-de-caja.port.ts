/**
 * Meter plata a la caja, visto desde despacho.
 *
 * Existe para la RENDICIÓN: lo que el repartidor cobró en la calle entra a la
 * caja del negocio cuando el camión vuelve, no antes. Mientras está afuera, esa
 * plata está en su bolsillo y decir que está en el cajón sería mentirle al
 * arqueo.
 *
 * Es un puerto y no una llamada a tesorería por la razón de siempre: despacho no
 * depende de tesorería, depende de un contrato.
 */
export abstract class MovimientoDeCajaPort {
  abstract registrar(input: {
    /** Opcional desde C1: sin cuenta, se resuelve desde el medio. */
    cuentaId?: string;
    /** Positivo entra, negativo sale. */
    delta: number;
    concepto: string;
    /** Con qué medio: es lo que hace que el arqueo cuadre por separado. */
    medioPago?: string;
    /** Dos llamadas con la misma referencia son un solo movimiento. */
    referenciaId?: string;
  }): Promise<void>;
}
