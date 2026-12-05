import { DomainEvent } from '@shared/domain/domain-event';

/** Se cerró la caja del día para una cuenta; el resumen quedó congelado. */
export class CajaCerradaEvent implements DomainEvent {
  readonly eventName = 'caja.cerrada';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly cuentaId: string,
    /** Día cerrado en formato ISO 'YYYY-MM-DD'. */
    readonly fecha: string,
    /** Montos del resumen congelado, en pesos CLP. */
    readonly cobros: number,
    readonly egresos: number,
    readonly ventasDelDia: number,
    readonly saldoInicial: number,
    readonly saldoFinal: number,
    /** saldoFinal − (saldoInicial + cobros − egresos): 0 si la caja cuadra. */
    readonly descuadre: number,
    /**
     * C2: el cuadre por medio. Los campos de arriba siguen siendo los del
     * EFECTIVO, así que el consumidor que ya existía no cambia. Vacío en los
     * cierres anteriores a que existiera el dato.
     */
    readonly lineas: ReadonlyArray<{ medio: string; esperado: number; declarado: number | null; descuadre: number | null }> = [],
    /** Hubo cobros con tarjeta y se cerró sin voucher (o con $0). */
    readonly sinVoucher: boolean = false,
  ) {
    this.occurredOn = new Date();
  }
}
