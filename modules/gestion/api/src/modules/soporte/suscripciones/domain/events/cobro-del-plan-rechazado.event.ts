import { DomainEvent } from '@shared/domain/domain-event';

/**
 * LA TARJETA RECHAZÓ EL COBRO DEL MES (O3-CA3).
 *
 * Se registra UNA VEZ POR RECHAZO, en el momento en que la suscripción pasa a
 * `con_problemas`: la sincronización diaria vuelve a leer el mismo rechazo
 * todos los días y ya no dispara nada, porque el estado no cambia.
 *
 * Notificaciones lo convierte en el aviso de la campana y el correo al dueño
 * (`OnCobroDelPlanRechazadoHandler`).
 */
export class CobroDelPlanRechazado implements DomainEvent {
  readonly eventName = 'suscripcion.cobro_rechazado';

  constructor(
    /** La suscripción. */
    readonly aggregateId: string,
    readonly occurredOn: Date,
    /** El negocio al que hay que avisarle. */
    readonly negocioId: string,
    readonly plan: string,
    /** Identifica el cobro rechazado en la pasarela. `null` si no lo detalla. */
    readonly referenciaDelCobro: string | null,
    /** Lo que se intentó cobrar, en pesos. `null` si la pasarela no lo dice. */
    readonly monto: number | null,
    /** Los últimos cuatro de la tarjeta que rebotó, si los sabemos. */
    readonly ultimos4: string | null,
    /** Hasta cuándo cubre lo que ya se pagó. `null` si nunca se cobró nada. */
    readonly cubiertoHasta: Date | null,
    /** Si el cobro rechazado era el del mes o el del año (desde el 11-10-2026). */
    readonly periodicidad: 'mensual' | 'anual' = 'mensual',
    /** Qué no se pudo cobrar: el plan, o los adicionales de un plan anual. */
    readonly concepto: 'plan' | 'adicionales' = 'plan',
  ) {}
}
