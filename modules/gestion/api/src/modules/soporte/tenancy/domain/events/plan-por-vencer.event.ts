import { DomainEvent } from '@shared/domain/domain-event';

/**
 * Salió un aviso de que el plan del negocio vence (O2-RF8): a los 7, 3 o 1
 * días, o el día que vence. El módulo de notificaciones lo convierte en la
 * notificación de cada administrador (`OnPlanPorVencerHandler`).
 *
 * Trae el texto ya escrito y a quiénes va. El texto es el mismo del correo al
 * dueño, y quiénes son los administradores lo sabe identidad: la campanita solo
 * los entrega. Así notificaciones no depende de tenancy ni de identidad.
 */
export class PlanPorVencer implements DomainEvent {
  readonly eventName = 'tenant.plan-por-vencer';
  readonly occurredOn = new Date();

  constructor(
    readonly aggregateId: string,
    /** 7, 3, 1 o 0. */
    readonly umbral: number,
    /** Identifica el aviso: con la misma referencia, el mismo día, no se repite. */
    readonly referenciaId: string,
    readonly titulo: string,
    readonly mensaje: string,
    /** Ids de los administradores activos. Vacío: para todo el negocio. */
    readonly destinatarios: string[],
  ) {}
}
