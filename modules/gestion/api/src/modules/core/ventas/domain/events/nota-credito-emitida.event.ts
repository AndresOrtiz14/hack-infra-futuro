import { DomainEvent } from '@shared/domain/domain-event';
import { Money } from '@shared/domain/value-objects/money.vo';
import { ReferenciaComprobante, SnapshotFiscal } from '../snapshot-fiscal';

/**
 * Lo que de la mercadería devuelta vuelve al stock (29-11-2026). No es dato
 * fiscal: es para inventario, que antes reponía lo que dijeran los renglones.
 */
export interface LoQueVuelveAlStock {
  /** `false`: volvió rota o vencida. Entra y sale como merma, no vuelve al estante. */
  vuelveAlEstante: boolean;
  /** Por renglón de la nota (`numeroLinea` del snapshot): lo que puede volver, nunca más de lo vendido. */
  lineas: Array<{ numeroLinea: number; cantidad: number }>;
}

/**
 * Se emitió una nota de crédito (DTE 61). Lleva el snapshot fiscal (receptor
 * reutilizado del comprobante original, totales, líneas) y la `referencia` al
 * documento rectificado. El folio de la referencia (FolioRef) NO viaja acá: es
 * fiscal quien lo resuelve desde el DTE del `comprobanteId`.
 */
export class NotaCreditoEmitida implements DomainEvent {
  readonly eventName = 'nota-credito.emitida';
  readonly occurredOn: Date;

  constructor(
    public readonly aggregateId: string,
    public readonly comprobanteId: string,
    public readonly folio: number,
    public readonly motivo: string,
    public readonly referencia: ReferenciaComprobante,
    /**
     * Cómo se le devolvió la plata: 'efectivo' saca del cajón, 'tarjeta' sale
     * de la cuenta donde entró el cobro con tarjeta, 'a_favor' deja saldo en la
     * cuenta del cliente. Tesorería se ramifica con esto — hacer dos cosas
     * sería devolverle el doble.
     */
    public readonly formaDevolucion: 'efectivo' | 'tarjeta' | 'a_favor',
    public readonly snapshot: SnapshotFiscal,
    /** Ausente en las notas de antes del 29-11-2026: ahí inventario repone lo del snapshot. */
    public readonly alStock?: LoQueVuelveAlStock,
  ) {
    this.occurredOn = new Date();
  }

  /** Total de la nota (= snapshot.totales.total). Compat con consumidores actuales. */
  get total(): Money {
    return this.snapshot.totales.total;
  }
}
