import { DomainEvent } from '@shared/domain/domain-event';
import { Money } from '@shared/domain/value-objects/money.vo';

/**
 * Se le pagó al proveedor UNA PARTE de la factura (un abono).
 *
 * Es un evento propio y no `compra.pagada` porque tesorería descuenta la caja
 * con la referencia de cada pago: con `compra.pagada` el segundo abono de la
 * misma factura se reconocía como repetido y no salía de la caja. Cada abono
 * lleva su id, que es lo que hace idempotente su movimiento de caja.
 */
export class CompraAbonada implements DomainEvent {
  readonly eventName = 'compra.abonada';
  readonly occurredOn = new Date();

  constructor(
    readonly aggregateId: string,
    readonly proveedorId: string,
    readonly abonoId: string,
    readonly cuentaId: string,
    readonly medioPago: string,
    readonly monto: Money,
    /** Lo que queda por pagar después de este abono. 0 = quedó pagada. */
    readonly saldo: Money,
  ) {}
}
