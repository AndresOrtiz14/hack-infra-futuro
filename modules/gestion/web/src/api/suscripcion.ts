import { http } from './client'
import { rutaQueNoExiste } from './error-con-detalle'
import { seVende, type CodigoDePlan, type Periodicidad, type PlanEnVenta } from './plan'

/**
 * PAGAR EL PLAN CON TARJETA, TODOS LOS MESES O UNA VEZ AL AÑO (PRD del onboarding, O3).
 *
 * La tarjeta nunca pasa por acá: el backend pide a la pasarela (Flow) una
 * dirección donde la persona inscribe su tarjeta, y la pantalla solo la manda
 * para allá. Al terminar, la pasarela la devuelve a
 * `/configuracion?pestana=plan&suscripcion=ok` (o `=error`).
 *
 * Todos los caminos viven acá: si el backend cambia uno, se cambia en una línea.
 * Están alineados con lo que construye el paquete del cobro (B3,
 * `suscripciones/spec.md`), que en dos puntos se apartó de lo provisional.
 */

/** 409 de `inscribirTarjeta` mientras GESTIO no tenga cuenta en la pasarela. */
export const PASARELA_APAGADA = 'PASARELA_APAGADA'

/** Lo que devuelve el backend para mandar a la persona a inscribir su tarjeta. */
export interface DestinoDeLaPasarela {
  url: string
}

export const suscripcionApi = {
  /**
   * Inscribir la tarjeta para pagar `plan` todos los meses o una vez al año.
   * Con una suscripción ya vigente responde 409 `SUSCRIPCION_YA_VIGENTE`: para
   * eso está `cambiarTarjeta`. El monto no viaja: lo pone el backend.
   */
  inscribirTarjeta: (plan: PlanEnVenta, periodicidad: Periodicidad = 'mensual') =>
    http.post<DestinoDeLaPasarela>('/suscripcion/tarjeta', { plan, periodicidad }),
  /**
   * CAMBIAR LA TARJETA de la suscripción vigente. El PRD (O3-RF9) lo pensó
   * como repetir `tarjeta`; el backend de cobro lo hizo ruta propia. Si esa
   * ruta no existe se usa la del PRD. Ninguna de las dos cobra: las dos
   * devuelven la dirección donde se inscribe la tarjeta, así que probar la
   * segunda no repite nada que toque plata. La del PRD pide el plan, y con uno
   * que ya no se vende (Pro) no se usa: sería contratarlo de nuevo.
   */
  cambiarTarjeta: async (plan: CodigoDePlan): Promise<DestinoDeLaPasarela> => {
    try {
      return await http.post<DestinoDeLaPasarela>('/suscripcion/cambiar-tarjeta')
    } catch (e) {
      if (rutaQueNoExiste(e) && seVende(plan)) return http.post<DestinoDeLaPasarela>('/suscripcion/tarjeta', { plan })
      throw e
    }
  },
  /** Cancela al final del período: el plan sigue hasta `pagadoHasta` (O3-RF8). */
  cancelar: () => http.post<unknown>('/suscripcion/cancelar'),
  // CAMBIAR EL PLAN DE LA SUSCRIPCIÓN ANDANDO (O3-RF10) no existe en el
  // servidor: la pasarela no dice cómo cobra la diferencia. Se sacó la llamada
  // a una ruta que no existía (19-10-2026); la pantalla explica el camino.
  /**
   * El modo simulado (O3-RF12): hace de pasarela para probar el recorrido
   * entero sin Flow. Estos dos solo existen con `PASARELA_MODO=simulada`, son
   * públicos y reciben el `token` en el cuerpo. Contestan la `url` a la que
   * volver (la pestaña Plan); si no la traen, la pantalla vuelve sola.
   */
  aprobarSimulada: (token: string) =>
    http.post<Partial<DestinoDeLaPasarela> | undefined>('/suscripcion/simulada/aprobar', { token }),
  rechazarSimulada: (token: string) =>
    http.post<Partial<DestinoDeLaPasarela> | undefined>('/suscripcion/simulada/rechazar', { token }),
}
