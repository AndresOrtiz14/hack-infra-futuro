import { DomainEvent } from '@shared/domain/domain-event';

/**
 * LA CAJA INSTALADA SUBIÓ UNA VENTA CON EL TOTAL QUE ELLA COBRÓ (28-11-2026).
 *
 * La caja vende con su copia de las promociones. Si al subir el servidor ya no
 * aplica la misma (venció, la apagaron, o hay una nueva que la caja no
 * conocía), la venta se acepta con lo que de verdad se cobró, porque la
 * boleta ya está en manos del cliente, y queda marcada con este evento para
 * que el dueño la revise: va a la bitácora y a sus avisos.
 */
export class ComprobanteConElTotalDeLaCaja implements DomainEvent {
  readonly eventName = 'comprobante.con-el-total-de-la-caja';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    /** Lo que cobró la caja, en pesos: el total con que quedó la venta. */
    readonly cobrado: number,
    /** Lo que daban las promociones que corren al subirla, en pesos. */
    readonly delServidor: number,
  ) {
    this.occurredOn = new Date();
  }
}
