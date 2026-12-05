/**
 * SI AL NEGOCIO SE LE TERMINÓ LA PRUEBA Y NO HA ELEGIDO PLAN, preguntado en el
 * momento y no copiado del evento.
 *
 * El aviso "Se terminó tu prueba gratis" nace de `tenant.trial-vencido`, pero
 * ese evento puede despacharse tarde (el buzón lo reintenta) y el aviso queda
 * sin leer por semanas. Entretanto la plataforma puede activar el negocio a mano
 * o entrar un pago, y a quien ya paga no se le dice que se le acabó la prueba.
 * Notificaciones no conoce a tenancy: pregunta por acá.
 */
export abstract class PruebaDelNegocioPort {
  /** `false` si el negocio no existe: ante la duda, no se le dice a nadie que no paga. */
  abstract quedoSinPlanPorLaPrueba(tenantId: string): Promise<boolean>;
}
