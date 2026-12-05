/**
 * A QUIÉN SE LE AVISA QUE EL PLAN VENCE, visto desde tenancy.
 *
 * Tenancy sabe cuándo vence un negocio; quiénes son sus administradores y cuál
 * es el correo del dueño lo sabe identidad (y los datos del negocio). La
 * notificación la entrega el módulo de notificaciones escuchando
 * `tenant.plan-por-vencer`, así que este puerto solo responde a quién.
 */
export abstract class AvisosDelPlanPort {
  /** Ids de los administradores activos del negocio. */
  abstract administradoresActivos(tenantId: string): Promise<string[]>;
  /**
   * El correo del dueño: el de los datos del negocio y, si no hay, el del
   * primer administrador que tenga uno. `null` si no hay a quién escribirle.
   */
  abstract correoDelDueno(tenantId: string): Promise<string | null>;
}
