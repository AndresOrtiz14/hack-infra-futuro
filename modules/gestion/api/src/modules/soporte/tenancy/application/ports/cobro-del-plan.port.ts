/** Con qué se cobra el plan en esta instalación (O3-RF1). */
export type ModoDePasarela = 'flow' | 'simulada' | 'apagada';

export type EstadoDeSuscripcion = 'pendiente' | 'activa' | 'cancelada' | 'con_problemas';

/** La suscripción del negocio en la pasarela, tal como la ve la pantalla del plan. */
/** Cada cuánto cobra la suscripción: todos los meses, o una vez al año. */
export type PeriodicidadDelCobro = 'mensual' | 'anual';

export interface SuscripcionDelNegocio {
  estado: EstadoDeSuscripcion;
  periodicidad: PeriodicidadDelCobro;
  /** Solo marca y últimos cuatro: la tarjeta la guarda la pasarela (O3-RN2). */
  tarjeta: { marca: string; ultimos4: string } | null;
  /** ISO, o `null` si no hay cobro programado. */
  proximoCobro: string | null;
  /**
   * ISO. Hasta cuándo fue (o va) el mes gratis del plan anual, si ya se le dio.
   * `null` si nunca lo usó: el mes gratis se da una sola vez.
   */
  mesGratisHasta: string | null;
}

export interface CobroDelPlan {
  pasarela: ModoDePasarela;
  suscripcion: SuscripcionDelNegocio | null;
}

/**
 * CÓMO SE COBRA EL PLAN DE UN NEGOCIO, visto desde tenancy.
 *
 * Tenancy decide si un negocio puede vender y qué avisos ve; la pasarela sabe
 * si tiene una tarjeta inscrita y si el último cobro rebotó. Este puerto es el
 * único punto donde se juntan, así tenancy no conoce a Flow.
 *
 * Hasta que exista la pasarela lo cumple `SinPasarelaAdapter`: pasarela
 * apagada y sin suscripción. El paquete del cobro (O3) cambia el adaptador en
 * `tenancy.module.ts` y nada más.
 */
export abstract class CobroDelPlanPort {
  abstract consultar(tenantId: string): Promise<CobroDelPlan>;
}
