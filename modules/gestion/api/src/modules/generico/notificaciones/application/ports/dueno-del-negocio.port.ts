/** A quién escribirle cuando el aviso también va por correo. */
export interface DuenoDelNegocio {
  correo: string;
  nombreNegocio: string;
  /** Para armar el enlace de vuelta a SU negocio (`https://{subdominio}.higestio.com`). */
  subdominio: string;
}

/**
 * EL DUEÑO DEL NEGOCIO ACTIVO, para los avisos que no pueden quedarse solo en la
 * campana: el que no entra a la app en toda la semana igual tiene que enterarse
 * de que se le acaban los folios.
 *
 * El correo sale de la ficha del negocio, que es de donde lo toma el resto del
 * sistema (lo deja ahí el alta). Notificaciones no conoce a tenancy: pregunta
 * por acá.
 */
export abstract class DuenoDelNegocioPort {
  /** `null` si el negocio no dejó correo. */
  abstract buscar(): Promise<DuenoDelNegocio | null>;
  /**
   * Ids de los administradores activos del negocio, para el aviso que NO es
   * para todo el negocio: lo del plan y la tarjeta es de quien puede pagar, el
   * cajero no tiene qué hacer con eso (igual que `tenant.plan-por-vencer`).
   * Vacío si no hay ninguno.
   */
  abstract administradoresActivos(): Promise<string[]>;
}
