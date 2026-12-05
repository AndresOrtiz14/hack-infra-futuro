import { DomainEvent } from '@shared/domain/domain-event';
import { Money } from '@shared/domain/value-objects/money.vo';
import { SnapshotFiscal } from '../snapshot-fiscal';

/**
 * Un comprobante pasó de borrador a emitida con su correlativo asignado. Lleva
 * el SNAPSHOT FISCAL completo (receptor, totales, líneas, afecto, fecha) para
 * que `fiscal` arme el DTE sin volver a consultar a ventas. `total` se conserva
 * para los consumidores que solo miran el monto (tesorería, inventario, reportes).
 */
export class ComprobanteEmitido implements DomainEvent {
  readonly eventName = 'comprobante.emitido';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly clienteId: string,
    readonly tipoDocumento: string,
    readonly folio: number,
    readonly snapshot: SnapshotFiscal,
    /**
     * La guía de despacho que esta venta factura, si viene de una.
     *
     * Lo consume inventario: si viene, NO descuenta stock, porque la mercadería
     * ya salió al emitirse la guía. Sin esto, facturar una guía descontaba el
     * stock por segunda vez.
     */
    readonly remitoOrigenId: string | null = null,
  ) {
    this.occurredOn = new Date();
  }

  /** Total del documento (= snapshot.totales.total). Compat con consumidores actuales. */
  get total(): Money {
    return this.snapshot.totales.total;
  }
}
