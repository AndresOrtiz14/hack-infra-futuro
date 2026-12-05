import { DomainEvent } from '@shared/domain/domain-event';

/**
 * El SII aceptó un DTE (con o sin reparos). El documento comercial de origen
 * queda respaldado fiscalmente; contabilidad/reportes y el módulo ventas
 * pueden marcar la venta como declarada.
 */
export class DteAceptado implements DomainEvent {
  readonly eventName = 'dte.aceptado';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    /** Id del documento comercial de origen (venta, NC, ND, remito). */
    readonly documentoOrigenId: string,
    readonly tipoDte: number,
    readonly folio: number,
    /** true si fue 'aceptado_con_reparos' (aceptado pero con observaciones del SII). */
    readonly conReparos: boolean,
  ) {
    this.occurredOn = new Date();
  }
}
