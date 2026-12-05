import { DomainEvent } from '@shared/domain/domain-event';

/** El aviso de los 7 días (o 50 folios) y el de los 2 días (o 10 folios). Más chico = más urgente. */
export type NivelFolios = 7 | 2;

/**
 * A un tipo de documento le quedan folios para pocos días, al ritmo de la última
 * semana. Se emite una vez por nivel por juego de folios (O5-RF3), para que el
 * negocio pida folios nuevos antes de que la venta falle al emitir.
 */
export class FoliosPorAcabarse implements DomainEvent {
  readonly eventName = 'folios.por_acabarse';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly tipoDte: number,
    readonly nivel: NivelFolios,
    readonly foliosDisponibles: number,
    readonly consumoUltimos7Dias: number,
    /** Días completos que alcanzan al ritmo de la última semana; `null` si no hubo consumo. */
    readonly diasRestantes: number | null,
    /** Identifica el juego de folios avisado: cargar folios nuevos lo cambia. */
    readonly juego: string,
  ) {
    this.occurredOn = new Date();
  }
}
