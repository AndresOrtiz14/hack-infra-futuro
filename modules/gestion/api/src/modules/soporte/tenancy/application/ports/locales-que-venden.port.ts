/**
 * CUÁNTOS LOCALES DEL NEGOCIO ESTÁN VENDIENDO: abiertos y con al menos una
 * venta desde `desde`. Es lo que cuenta para el tope de personas de Pyme
 * (11-10-2026): un local que no vende no suma gente.
 *
 * Es un puerto porque la respuesta cruza dos módulos (los locales de tenancy y
 * las ventas), y eso es una consulta de infraestructura, no un repositorio.
 */
export abstract class LocalesQueVendenPort {
  /** Los del negocio del contexto. */
  abstract contar(desde: Date): Promise<number>;
}
