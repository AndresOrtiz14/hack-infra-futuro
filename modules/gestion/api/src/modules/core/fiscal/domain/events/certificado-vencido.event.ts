import { DomainEvent } from '@shared/domain/domain-event';

/**
 * EL CERTIFICADO DIGITAL VENCE EN MENOS DE UN DÍA, O YA VENCIÓ.
 *
 * La escalera de `certificado.por_vencer` avisaba a los 60, 30, 15 y 7 días, y
 * después nada: el día que vencía y todos los que siguieron, el SII rechazaba
 * cada documento sin que nadie se enterara. Este evento sale en cada revisión
 * diaria mientras siga así, y no una vez: es el aviso que no se puede perder.
 */
export class CertificadoVencido implements DomainEvent {
  readonly eventName = 'certificado.vencido';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    /** RUT del titular del certificado, en forma canónica. */
    readonly rutContribuyente: string,
    /** El `notValidAfter`, en ISO. */
    readonly venceEl: string,
    /** `false` el día que vence (todavía firma unas horas); `true` desde que venció. */
    readonly yaVencio: boolean,
  ) {
    this.occurredOn = new Date();
  }
}
