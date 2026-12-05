/** Lo que el traspaso copia de cada producto al armarse. */
export interface ProductoParaTraspaso {
  nombre: string;
  unidad: string;
  /** El costo de hoy, en pesos sin IVA, o `null` si no tiene. */
  costo: number | null;
}

/**
 * Los productos del catálogo, vistos desde el traspaso: nombre, unidad y
 * costo, que se copian al armarlo para que el papel diga lo que se mandó y
 * cuánto valía ese día. Un producto que no existe no viene en el mapa.
 */
export abstract class ProductosDelTraspasoPort {
  abstract datos(productoIds: string[]): Promise<Map<string, ProductoParaTraspaso>>;
}
