/** Un local abierto del negocio, y cómo está el producto ahí. */
export interface ProductoEnUnLocal {
  sucursalId: string;
  nombre: string;
  /** Si se vende ahí. Sin ficha en ese local cuenta como que sí (se abre al venderlo). */
  seVende: boolean;
  /** Lo que hay ahí, o `null` si todavía no tiene ficha en ese local. */
  cantidad: number | null;
}

/**
 * EN QUÉ LOCALES SE VENDE UN PRODUCTO (24-10-2026), visto desde inventario: es
 * una marca de la ficha de stock de cada local. Un puerto para que el caso de
 * uso no sepa de tablas.
 */
export abstract class DondeSeVendePort {
  /** Los locales abiertos del negocio, con el producto en cada uno. */
  abstract locales(productoId: string): Promise<ProductoEnUnLocal[]>;

  /**
   * Lo prende o lo apaga en un local. Si no tenía ficha ahí, se la abre en 0
   * (apagado igual tiene que poder tener stock que se conserva).
   */
  abstract cambiar(productoId: string, sucursalId: string, seVende: boolean): Promise<void>;

  /** Los productos apagados en ese local. */
  abstract apagadosEn(sucursalId: string): Promise<Set<string>>;
}
