import { DomainEvent } from '@shared/domain/domain-event';
import { NivelAlerta } from '../alertas-vencimiento';

/**
 * El certificado digital entró en un peldaño de la escalera de alertas
 * (60/30/15/7 días de su notValidAfter). Una vez por nivel (RN-13): sin
 * certificado vigente no se puede firmar ningún DTE.
 */
export class CertificadoPorVencer implements DomainEvent {
  readonly eventName = 'certificado.por_vencer';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    /** RUT del contribuyente dueño del certificado, en forma canónica. */
    readonly rutContribuyente: string,
    /** Peldaño alcanzado: 60, 30, 15 o 7 días. */
    readonly nivel: NivelAlerta,
    readonly diasParaVencer: number,
  ) {
    this.occurredOn = new Date();
  }
}
