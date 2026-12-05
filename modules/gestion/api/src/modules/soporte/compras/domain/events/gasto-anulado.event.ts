import { DomainEvent } from '@shared/domain/domain-event';
import { Money } from '@shared/domain/value-objects/money.vo';

/** Se anuló un gasto registrado: tesorería debe reponer el monto en la cuenta. */
export class GastoAnulado implements DomainEvent {
  readonly eventName = 'gasto.anulado';
  readonly occurredOn = new Date();

  constructor(
    readonly aggregateId: string,
    readonly cuentaId: string,
    readonly monto: Money,
    /**
     * Con qué se había pagado el gasto. Tesorería lo necesita para reponer la
     * plata donde estaba: anular un gasto pagado con tarjeta no devuelve
     * billetes al cajón.
     */
    readonly medioPago: string,
    /** El local del gasto, para reponer la plata parada ahí. Ver `GastoRegistrado`. */
    readonly sucursalId: string | null = null,
    /** El día del gasto, igual que en `GastoRegistrado`. Ausente en los eventos de antes. */
    readonly diaDelGasto: string | null = null,
  ) {}
}
