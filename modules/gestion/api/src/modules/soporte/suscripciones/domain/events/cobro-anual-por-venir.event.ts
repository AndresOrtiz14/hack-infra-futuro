import { DomainEvent } from '@shared/domain/domain-event';

/**
 * SE VIENE EL COBRO DEL AÑO (11-10-2026): faltan siete días o menos para que
 * la pasarela le cobre a la tarjeta el plan anual, sea el primer año (al
 * terminar el mes gratis) o la renovación.
 *
 * Se registra UNA VEZ POR COBRO: la suscripción anota para qué fecha ya avisó
 * (`avisoDeRenovacionPara`), y la sincronización diaria que la vuelve a leer
 * mañana no dispara nada.
 *
 * Notificaciones lo convierte en el aviso de la campana y el correo al dueño
 * (`OnCobroAnualPorVenirHandler`).
 */
export class CobroAnualPorVenir implements DomainEvent {
  readonly eventName = 'suscripcion.cobro_anual_por_venir';

  constructor(
    /** La suscripción. */
    readonly aggregateId: string,
    readonly occurredOn: Date,
    /** El negocio al que hay que avisarle. */
    readonly negocioId: string,
    readonly plan: string,
    /** Lo que se va a cobrar, en pesos con IVA: el año entero. */
    readonly monto: number,
    /** El día del cobro, como lo dice la pasarela. */
    readonly cobraEl: Date,
    /** Los últimos cuatro de la tarjeta, si los sabemos. */
    readonly ultimos4: string | null,
    /** Es el primer año, el que se cobra al terminar el mes gratis. */
    readonly esElPrimero: boolean,
  ) {}
}
