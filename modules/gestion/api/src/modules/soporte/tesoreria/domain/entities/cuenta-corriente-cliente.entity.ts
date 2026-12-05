import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TipoMovimientoCtaCte } from '../value-objects/tipo-movimiento-cta-cte.vo';
import { OrigenMovimientoCtaCte } from '../value-objects/origen-movimiento-cta-cte.vo';
import { MovimientoCtaCte } from './movimiento-cta-cte.entity';
import { CuentaCorrienteCreadaEvent } from '../events/cuenta-corriente-creada.event';
import { MovimientoCtaCteAplicadoEvent } from '../events/movimiento-cta-cte-aplicado.event';

export interface CuentaCorrienteClienteProps {
  /** Referencia al cliente del módulo clientes — solo por id. */
  clienteId: UniqueEntityId;
  saldoDeudor: Money;
  movimientos: MovimientoCtaCte[];
}

export interface CrearCuentaCorrienteClienteParams {
  clienteId: UniqueEntityId;
}

/**
 * Agregado CuentaCorrienteCliente (spec.md): el balance deudor/acreedor de un
 * cliente. Nace en cero al crear el cliente (`cliente.creado`) y reacciona de
 * forma asíncrona a `ventas` para mantener la deuda al día — nunca la
 * modifica un caller directamente, solo `cargar`/`abonar`.
 *
 * RN-01 — Kardex: toda alteración al `saldoDeudor` deja un `MovimientoCtaCte`
 * inmutable (`cargar` = cargo que aumenta la deuda; `abonar` = abono que la
 * reduce). El saldo puede quedar negativo (cliente a favor, ej. una NC mayor
 * que su deuda pendiente) — el dominio no lo prohíbe.
 */
export class CuentaCorrienteCliente extends AggregateRoot<CuentaCorrienteClienteProps> {
  private constructor(props: CuentaCorrienteClienteProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /** Nace en saldo cero, sin movimientos. Registra `cuenta-corriente.creada`. */
  static crear(params: CrearCuentaCorrienteClienteParams): CuentaCorrienteCliente {
    const cuenta = new CuentaCorrienteCliente({
      clienteId: params.clienteId,
      saldoDeudor: Money.cero(),
      movimientos: [],
    });
    cuenta.record(new CuentaCorrienteCreadaEvent(cuenta.id.toString(), params.clienteId.toString()));
    return cuenta;
  }

  /** Rehidrata desde persistencia: sin eventos ni validaciones (el estado guardado ya fue válido). */
  static desdePersistencia(props: CuentaCorrienteClienteProps, id: UniqueEntityId): CuentaCorrienteCliente {
    return new CuentaCorrienteCliente(props, id);
  }

  /**
   * Idempotencia (los handlers de eventos pueden invocarse dos veces — camino
   * rápido + reintento del outbox, ver `domain-event-bus.ts`): si YA existe un
   * movimiento con esa `referenciaId`, no se aplica de nuevo. Evita cargar o
   * abonar dos veces la misma venta/NC/ND/cobro.
   */
  yaAplico(referenciaId: string): boolean {
    return this.props.movimientos.some((m) => m.referenciaId === referenciaId);
  }

  /** Cargo: aumenta la deuda (venta emitida, nota de débito, reversa de un cobro anulado). */
  cargar(monto: Money, origen: OrigenMovimientoCtaCte, referenciaId: string, fecha: Date = new Date()): void {
    this.aplicar(TipoMovimientoCtaCte.CARGO, monto, origen, referenciaId, fecha);
  }

  /** Abono: reduce la deuda (cobro registrado, nota de crédito, reversa de una venta anulada). */
  abonar(monto: Money, origen: OrigenMovimientoCtaCte, referenciaId: string, fecha: Date = new Date()): void {
    this.aplicar(TipoMovimientoCtaCte.ABONO, monto, origen, referenciaId, fecha);
  }

  private aplicar(
    tipo: TipoMovimientoCtaCte,
    monto: Money,
    origen: OrigenMovimientoCtaCte,
    referenciaId: string,
    fecha: Date,
  ): void {
    const movimiento = MovimientoCtaCte.crear({
      cuentaCorrienteId: this.id,
      tipo,
      monto,
      origen,
      referenciaId,
      fecha,
    });
    this.props.movimientos.push(movimiento);
    this.props.saldoDeudor = tipo.esCargo()
      ? this.props.saldoDeudor.sumar(monto)
      : this.props.saldoDeudor.restar(monto);
    this.record(
      new MovimientoCtaCteAplicadoEvent(
        this.id.toString(),
        this.props.clienteId.toString(),
        tipo.codigo,
        monto.pesos,
        origen.codigo,
        referenciaId,
        this.props.saldoDeudor.pesos,
      ),
    );
  }

  /**
   * Monto total ya cargado/abonado bajo una `referenciaId` dada (ej. el total
   * que se cargó al emitir una venta, para poder revertirlo exacto cuando esa
   * venta se anula — `comprobante.anulado` no viaja con el monto, así que se
   * recupera del propio kardex, que es la fuente de verdad).
   */
  montoAplicadoPara(referenciaId: string, tipo?: TipoMovimientoCtaCte): Money {
    return this.props.movimientos
      .filter((m) => m.referenciaId === referenciaId && (tipo === undefined || m.tipo.codigo === tipo.codigo))
      .reduce((acumulado, m) => acumulado.sumar(m.monto), Money.cero());
  }

  get clienteId(): UniqueEntityId {
    return this.props.clienteId;
  }

  get saldoDeudor(): Money {
    return this.props.saldoDeudor;
  }

  get movimientos(): ReadonlyArray<MovimientoCtaCte> {
    return this.props.movimientos;
  }
}
