export interface UnidadAlternativaDeProducto {
  nombre: string;
  /** Cómo se llama la otra forma de venderlo ("unidad"). */
  unidad: string;
  /** Lo que se cobra por una, en pesos. */
  precio: number;
  /** Cuánto de la unidad base entra en una (una palta = 0,25 kg). */
  equivalencia: number;
  /** '19' o '0': hereda el IVA del producto. */
  tasaIva: string;
}

/**
 * La segunda forma de vender el mismo producto, vista desde ventas.
 *
 * Es un puerto y no una llamada a catálogo por la razón de siempre: ventas no
 * depende de catálogo, depende de un contrato.
 */
export abstract class UnidadAlternativaPort {
  /** `null` si ese producto se vende de una sola forma. */
  abstract consultar(productoId: string): Promise<UnidadAlternativaDeProducto | null>;
}
