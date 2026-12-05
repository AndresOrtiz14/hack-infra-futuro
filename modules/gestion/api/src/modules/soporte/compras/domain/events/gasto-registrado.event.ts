import { DomainEvent } from '@shared/domain/domain-event';
import { Money } from '@shared/domain/value-objects/money.vo';

/** Se registró un gasto: ya salió la plata de la cuenta de tesorería. */
export class GastoRegistrado implements DomainEvent {
  readonly eventName = 'gasto.registrado';
  readonly occurredOn = new Date();

  constructor(
    readonly aggregateId: string,
    readonly categoriaId: string,
    readonly cuentaId: string,
    readonly medioPago: string,
    readonly monto: Money,
    /**
     * El local del gasto (`null` = General del negocio). Tesorería anota la
     * salida de plata parada en ese local, aunque el gasto se haya registrado
     * desde "Todos los locales". Ausente en los eventos encolados antes.
     */
    readonly sucursalId: string | null = null,
    /**
     * El día del gasto ('AAAA-MM-DD', calendario de Chile). Tesorería lo usa
     * para no descontar de la caja un gasto de un día que ya se cerró contando
     * el cajón. Ausente en los eventos encolados antes.
     */
    readonly diaDelGasto: string | null = null,
  ) {}
}
