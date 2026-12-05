import { DomainEvent } from '@shared/domain/domain-event';
import type { OrigenVerificacionRut } from '../entities/configuracion-tenant.entity';

/**
 * EL SII RECONOCIÓ EL RUT DEL NEGOCIO.
 *
 * Importa avisarlo, y no solo guardarlo, por el caso del que recién parte: pide
 * la autorización al SII, pasan semanas, y el sistema lo va reconsultando solo.
 * El día que aparece, el comerciante tiene que enterarse sin haber estado
 * mirando la pantalla de configuración.
 */
export class RutConfirmado implements DomainEvent {
  readonly eventName = 'negocio.rut_confirmado';
  readonly occurredOn: Date;

  constructor(
    /** El id de la configuración del tenant. */
    readonly aggregateId: string,
    readonly rut: string,
    readonly origen: OrigenVerificacionRut,
    readonly razonSocialSii: string | null,
  ) {
    this.occurredOn = new Date();
  }
}
