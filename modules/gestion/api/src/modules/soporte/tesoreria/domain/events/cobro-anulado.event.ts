import { DomainEvent } from '@shared/domain/domain-event';
import { ImputacionRegistrada } from './cobro-registrado.event';

/**
 * Un cobro pagado fue anulado. La capa de aplicación lo consume para revertir:
 * 1) debitar la cuenta destino vía `Cuenta.aplicarMovimiento(−total)` (RN-14),
 * 2) restituir el pendiente de cada venta imputada (módulo ventas) — mismo rol
 *    que las `ImputacionCobro` del Django, que eran la fuente de verdad para
 *    revertir `Boleta.monto_cobrado` al anular la OP.
 */
export class CobroAnuladoEvent implements DomainEvent {
  readonly eventName = 'cobro.anulado';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly clienteId: string,
    readonly cuentaDestinoId: string,
    /** Total que había entrado a la cuenta, en pesos CLP. */
    readonly total: number,
    readonly imputaciones: ReadonlyArray<ImputacionRegistrada>,
  ) {
    this.occurredOn = new Date();
  }
}
