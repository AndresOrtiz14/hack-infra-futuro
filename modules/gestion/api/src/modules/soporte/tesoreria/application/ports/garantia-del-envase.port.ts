/** El envase retornable de un producto, visto desde la caja. */
export interface GarantiaDelEnvase {
  /** El nombre del producto, para el concepto: "Cerveza 1 L". */
  nombre: string;
  /** Lo que se cobra (y se devuelve) por cada casco, CLP. */
  deposito: number;
}

/**
 * CUÁNTO SE DEVUELVE POR CADA CASCO (#31 de la lista del 29-11). Lo sabe el
 * catálogo (el depósito del envase de cada producto); la caja solo lo lee, para
 * que el monto lo ponga el servidor y no el que aprieta el botón.
 */
export abstract class GarantiaDelEnvasePort {
  /** `null` si el producto no existe o no tiene envase retornable. */
  abstract de(productoId: string): Promise<GarantiaDelEnvase | null>;
}
