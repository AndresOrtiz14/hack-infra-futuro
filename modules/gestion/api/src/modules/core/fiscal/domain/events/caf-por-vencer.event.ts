import { DomainEvent } from '@shared/domain/domain-event';
import { NivelAlerta } from '../alertas-vencimiento';

/**
 * Un CAF entró en un peldaño de la escalera de alertas (60/30/15/7 días de su
 * vencimiento a los 6 meses). Se emite una sola vez por nivel (RN-11) para que
 * application avise que hay que solicitar un CAF nuevo antes de quedarse sin folios.
 */
export class CafPorVencer implements DomainEvent {
  readonly eventName = 'caf.por_vencer';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly tipoDte: number,
    /** Peldaño alcanzado: 60, 30, 15 o 7 días. */
    readonly nivel: NivelAlerta,
    readonly diasParaVencer: number,
    readonly foliosDisponibles: number,
  ) {
    this.occurredOn = new Date();
  }
}
