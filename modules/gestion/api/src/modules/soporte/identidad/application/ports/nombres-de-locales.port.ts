/**
 * El nombre de cada local por su id, para mostrar "Local Centro" en la
 * bitácora en vez de un uuid. Los locales son de `tenancy`; identidad solo los
 * lee, y por eso va detrás de un puerto.
 */
export abstract class NombresDeLocalesPort {
  /** Los ids que no existen (o son de otro negocio) simplemente no vienen en el mapa. */
  abstract nombresDe(ids: readonly string[]): Promise<Map<string, string>>;
}
