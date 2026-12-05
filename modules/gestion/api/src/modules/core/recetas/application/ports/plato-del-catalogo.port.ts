export interface PlatoDelCatalogo {
  id: string;
  nombre: string;
  /** Precio de venta actual, en pesos. */
  precio: number;
  /** Un plato dado de baja no se puede seguir pidiendo, pero sí se sigue viendo en las comandas viejas. */
  activo: boolean;
  /** '19' o '0'. La necesita el cobro: en una carta conviven afectos y exentos. */
  tasaIva: string;
  /**
   * Lo que cuesta, en pesos. `null` si no está cargado.
   *
   * Lo necesita el costeo de recetas: sin el costo de los insumos no se puede
   * decir cuánto deja un plato, y `null` es distinto de cero — cero sería
   * "regalado" y mentiría el margen.
   */
  costo: number | null;
  /** En qué unidad se lleva el stock: "kg", "lt", "un". Texto libre del comerciante. */
  unidad: string;
  /** `true` si lo arma la cocina: puede tener receta propia y ser una sub receta. */
  sePrepara: boolean;
}

/**
 * Los platos de la carta, vistos desde el salón.
 *
 * Es un puerto y no una llamada al catálogo por la razón de siempre: el salón
 * no depende del catálogo, depende de un contrato. Y hay una razón concreta
 * además de la arquitectura: la carta guarda solo el id del producto, así que
 * el nombre y el precio SIEMPRE salen de acá. Copiarlos en la carta haría que
 * un cambio de precio la dejara mintiendo.
 */
export abstract class PlatoDelCatalogoPort {
  /** Los platos pedidos, de una. Los que no existan simplemente no vienen. */
  abstract consultar(productoIds: string[]): Promise<PlatoDelCatalogo[]>;
}
