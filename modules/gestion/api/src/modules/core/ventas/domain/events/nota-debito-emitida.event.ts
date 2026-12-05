import { DomainEvent } from '@shared/domain/domain-event';
import { Money } from '@shared/domain/value-objects/money.vo';
import { ReferenciaComprobante, SnapshotFiscal } from '../snapshot-fiscal';

/**
 * Se emitió una nota de débito (DTE 56). Lleva el snapshot fiscal (receptor
 * reutilizado del comprobante original, totales, líneas) y la `referencia` al
 * documento rectificado. El folio de la referencia (FolioRef) NO viaja acá: es
 * fiscal quien lo resuelve desde el DTE del `comprobanteId`.
 */
export class NotaDebitoEmitida implements DomainEvent {
  readonly eventName = 'nota-debito.emitida';
  readonly occurredOn: Date;

  constructor(
    public readonly aggregateId: string,
    public readonly comprobanteId: string,
    public readonly folio: number,
    public readonly motivo: string,
    public readonly referencia: ReferenciaComprobante,
    public readonly snapshot: SnapshotFiscal,
    /**
     * Cómo se pagó la venta que la nota corrige (24-10-2026): 'contado',
     * 'credito' o 'sin_costo'. Con contado, la nota no le suma deuda al
     * cliente. Ausente en los eventos de antes: se cargan como siempre.
     */
    public readonly formaPagoDelOriginal?: string,
  ) {
    this.occurredOn = new Date();
  }

  /** Total de la nota (= snapshot.totales.total). Compat con consumidores actuales. */
  get total(): Money {
    return this.snapshot.totales.total;
  }
}
