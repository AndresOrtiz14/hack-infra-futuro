export interface EnvaseDeProducto {
  nombre: string;
  /** Precio del producto en sí, sin el envase. */
  precioProducto: number;
  /** Lo que se cobra por cada envase no devuelto. */
  deposito: number;
  tasaIva: string;
}

/** El envase retornable de un producto, visto desde ventas. */
export abstract class EnvaseDeProductoPort {
  /** `null` si ese producto no tiene envase retornable. */
  abstract consultar(productoId: string): Promise<EnvaseDeProducto | null>;
}
