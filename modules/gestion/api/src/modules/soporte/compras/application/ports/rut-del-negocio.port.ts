/**
 * EL RUT DEL PROPIO NEGOCIO.
 *
 * Sirve para no cargar una factura que vino a nombre de otra empresa: no le da
 * crédito fiscal al negocio y casi siempre es un archivo equivocado. Null si el
 * negocio todavía no declaró su RUT; entonces no se puede comprobar y se deja
 * pasar.
 */
export abstract class RutDelNegocioPort {
  abstract rut(): Promise<string | null>;
}
