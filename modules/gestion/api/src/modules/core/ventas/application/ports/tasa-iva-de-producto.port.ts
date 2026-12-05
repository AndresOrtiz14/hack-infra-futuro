/**
 * Con qué IVA se vende cada producto, visto desde ventas.
 *
 * Lo usa el retiro del encargo: la boleta tiene que llevar la misma tasa con
 * la que ese producto sale en el mostrador (un exento es exento también cuando
 * se encargó). Lo que no está en el mapa se vende con 19%.
 */
export abstract class TasaIvaDeProductoPort {
  /** Código de la tasa por id de producto ('19', '0'...). */
  abstract tasasDe(productoIds: string[]): Promise<Map<string, string>>;
}
