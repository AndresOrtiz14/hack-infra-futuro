import { Entity } from '@shared/domain/entity';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { MedioPago } from '../value-objects/medio-pago.vo';
import { Money } from '@shared/domain/value-objects/money.vo';

interface MovimientoCuentaProps {
  /** Cuenta (caja/banco/billetera) afectada. */
  cuentaId: UniqueEntityId;
  /** Delta aplicado: positivo ingreso, negativo egreso (igual que `Cuenta.aplicarMovimiento`). */
  delta: Money;
  concepto: string;
  /** Snapshot del saldo DESPUÉS de aplicar este movimiento. */
  saldoResultante: Money;
  /** Momento en que se registró el movimiento. */
  fecha: Date;
  /**
   * Con qué se movió la plata. `null` cuando no aplica o no se declaró:
   * apertura de caja, ajuste manual, movimientos anteriores a este campo.
   *
   * Es lo que permite que el arqueo separe lo que está EN EL CAJÓN (efectivo)
   * de lo que entró por tarjeta o transferencia: sumar todo junto hacía que el
   * conteo nunca cuadrara, porque el cajero solo puede contar los billetes.
   */
  medioPago: MedioPago | null;
  /**
   * Id del documento origen (`compra:{facturaId}`, `gasto:{gastoId}`…), null
   * en movimientos manuales (vía `POST /cuentas/:id/movimientos`). Es la base
   * de la idempotencia ante una reentrega del mismo evento (camino rápido +
   * outbox, ver `DomainEventBus`), en dos niveles: el chequeo bajo lock dentro
   * de `CuentaRepository.aplicarMovimientoAtomico`, y el índice único
   * `(tenant_id, referencia_id)` como red de seguridad. El
   * `existeConReferencia` que corre antes es solo un atajo para no tomar el
   * lock en cada reentrega.
   *
   * La clave es TENANT-WIDE, sin la cuenta: dos movimientos legítimos del
   * mismo documento no pueden compartir referencia, y por eso existen sufijos
   * como `gasto:{id}` / `gasto-anulacion:{id}`.
   */
  referenciaId: string | null;
}

/**
 * Entidad hija "de trazabilidad" de `Cuenta`: el registro inmutable de UN
 * movimiento de saldo. No es parte del agregado EN MEMORIA (`Cuenta` sigue
 * guardando solo `saldo`, RN-02 de `cuenta.entity.ts`), pero **comparte su
 * frontera transaccional a propósito**: es su testigo, no tiene vida propia.
 * Se escribe dentro de `CuentaRepository.aplicarMovimientoAtomico`, en la
 * misma transacción que el saldo.
 *
 * Cuando eran dos escrituras separadas, un crash en el medio dejaba el saldo
 * movido sin fila que lo explicara — y al reintentar, la guarda por
 * `referenciaId` no encontraba nada y volvía a aplicar.
 */
export class MovimientoCuenta extends Entity<MovimientoCuentaProps> {
  private constructor(props: MovimientoCuentaProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(props: {
    cuentaId: UniqueEntityId;
    delta: Money;
    concepto: string;
    saldoResultante: Money;
    referenciaId?: string | null;
    medioPago?: MedioPago | null;
    /**
     * Cuándo cuenta el movimiento. Por defecto, ahora. Solo lo fija quien
     * necesita que caiga ANTES de un corte (el ajuste al abrir va un instante
     * antes de la apertura, para no entrar en el turno que abre).
     */
    fecha?: Date;
  }): MovimientoCuenta {
    return new MovimientoCuenta({
      cuentaId: props.cuentaId,
      delta: props.delta,
      concepto: props.concepto,
      saldoResultante: props.saldoResultante,
      referenciaId: props.referenciaId ?? null,
      medioPago: props.medioPago ?? null,
      fecha: props.fecha ?? new Date(),
    });
  }

  static desdePersistencia(props: MovimientoCuentaProps, id: UniqueEntityId): MovimientoCuenta {
    return new MovimientoCuenta(props, id);
  }

  get cuentaId(): UniqueEntityId {
    return this.props.cuentaId;
  }

  get delta(): Money {
    return this.props.delta;
  }

  get concepto(): string {
    return this.props.concepto;
  }

  get saldoResultante(): Money {
    return this.props.saldoResultante;
  }

  get fecha(): Date {
    return this.props.fecha;
  }

  get referenciaId(): string | null {
    return this.props.referenciaId;
  }

  get medioPago(): MedioPago | null {
    return this.props.medioPago;
  }

  /** ¿Esta plata está físicamente en el cajón? Es lo que el cajero puede contar. */
  esEfectivo(): boolean {
    return this.props.medioPago?.esEfectivo() ?? false;
  }
}
