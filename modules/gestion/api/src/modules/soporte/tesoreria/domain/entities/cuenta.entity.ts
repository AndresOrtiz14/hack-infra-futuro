import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TipoCuenta } from '../value-objects/tipo-cuenta.vo';
import { CuentaCreadaEvent } from '../events/cuenta-creada.event';
import { MovimientoDeCuentaAplicadoEvent } from '../events/movimiento-de-cuenta-aplicado.event';
import { CuentaEnDescubiertoEvent } from '../events/cuenta-en-descubierto.event';
import {
  NombreCuentaVacioException,
  ConceptoMovimientoVacioException,
  MovimientoNuloException,
  CuentaInactivaException,
  CuentaConSaldoException,
  TopeDelCajonInvalidoException,
} from '../../tesoreria.exceptions';

export interface CuentaProps {
  nombre: string;
  tipo: TipoCuenta;
  saldo: Money;
  activa: boolean;
  /**
   * La caja del uso diario: la que el punto de venta elige sola para acreditar
   * los cobros. A lo más una por tenant (regla entre agregados, la sostiene el
   * caso de uso que la marca).
   */
  esPrincipal: boolean;
  /** Para qué se usa (Mostrador, Caja chica...). Null = sin categorizar. */
  categoriaId: UniqueEntityId | null;
  /**
   * Con cuánto tiene que quedar el cajón al cerrar el día (el sencillo para
   * dar vuelto mañana). Null = el negocio no usa fondo fijo y deja lo que haya.
   */
  fondoFijo: Money | null;
  /**
   * Cuánta plata es demasiada para tener en el cajón. Al pasarlo, el sistema
   * avisa que conviene levantarla. Null = sin aviso.
   */
  topeDeEfectivo: Money | null;
  /**
   * Si la cuenta es de UN local o del negocio entero. Sin el dato manda el
   * tipo: la caja de efectivo es del local (nadie comparte el cajón) y el banco
   * y las billeteras son del negocio. La excepción es la cuenta de una máquina
   * integrada ("Mercado Pago por cobrar"): es billetera, pero de su local,
   * porque con dos locales la tarjeta de uno no puede aparecer en el turno del
   * otro (M3-RF2).
   */
  delLocal?: boolean;
}

export interface CrearCuentaParams {
  nombre: string;
  tipo: TipoCuenta;
  /** Saldo con que arranca la cuenta (migraciones, apertura). Default $0. */
  saldoInicial?: Money;
  categoriaId?: UniqueEntityId | null;
  /** Ver `CuentaProps.delLocal`. Sin el dato, manda el tipo. */
  delLocal?: boolean;
  /** Id fijado por el que llama, para que pedirla dos veces sea la misma cuenta. */
  id?: UniqueEntityId;
}

/**
 * Agregado Cuenta: caja, cuenta bancaria o billetera digital donde entra y
 * sale la plata del tenant (la `Cuenta` de `core/models.py` l.625-643 del
 * Django de referencia).
 *
 * ⚠️ RN-02 — acá se paga una deuda técnica del sistema anterior: allá
 * `Cuenta.saldo` se mutaba directo desde 7+ vistas y el
 * simulador. En este dominio `aplicarMovimiento` es el ÚNICO punto de
 * mutación del saldo: no hay setter, y cada movimiento exige concepto y deja
 * su evento de auditoría.
 */
export class Cuenta extends AggregateRoot<CuentaProps> {
  private constructor(props: CuentaProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /** RN-01: nombre obligatorio. Nace activa y registra `cuenta.creada`. */
  static crear(params: CrearCuentaParams): Cuenta {
    const nombre = Cuenta.validarNombre(params.nombre);
    const cuenta = new Cuenta(
      {
        nombre,
        tipo: params.tipo,
        saldo: params.saldoInicial ?? Money.cero(),
        activa: true,
        esPrincipal: false,
        categoriaId: params.categoriaId ?? null,
        fondoFijo: null,
        topeDeEfectivo: null,
        delLocal: params.delLocal,
      },
      params.id,
    );
    cuenta.record(
      new CuentaCreadaEvent(cuenta.id.toString(), nombre, params.tipo.codigo, cuenta.props.saldo.pesos),
    );
    return cuenta;
  }

  /** Rehidrata desde persistencia: sin eventos ni validaciones (el estado guardado ya fue válido). */
  static desdePersistencia(props: CuentaProps, id: UniqueEntityId): Cuenta {
    return new Cuenta(props, id);
  }

  /**
   * RN-02: ÚNICO punto de mutación del saldo. Delta positivo acredita
   * (cobro), negativo debita (egreso, reversa de cobro anulado).
   *
   * RN-03: exige concepto y delta ≠ $0. RN-05: la cuenta debe estar activa.
   * RN-04: el saldo PUEDE quedar negativo (la caja real a veces queda
   * descubierta); en ese caso además se registra `cuenta.en_descubierto`.
   */
  aplicarMovimiento(delta: Money, concepto: string): void {
    if (!this.props.activa) {
      throw new CuentaInactivaException(this.props.nombre);
    }
    const conceptoLimpio = (concepto ?? '').trim();
    if (conceptoLimpio === '') {
      throw new ConceptoMovimientoVacioException();
    }
    if (delta.esCero()) {
      throw new MovimientoNuloException();
    }
    const saldoResultante = this.props.saldo.sumar(delta);
    this.props.saldo = saldoResultante;
    this.record(
      new MovimientoDeCuentaAplicadoEvent(
        this.id.toString(),
        delta.pesos,
        saldoResultante.pesos,
        conceptoLimpio,
      ),
    );
    if (saldoResultante.esNegativo()) {
      this.record(new CuentaEnDescubiertoEvent(this.id.toString(), saldoResultante.pesos));
    }
  }

  /**
   * RN-06: solo con saldo cero (`CuentaConSaldoException` si no); una cuenta
   * con plata no puede "desaparecer" del dashboard. Idempotente.
   */
  desactivar(): void {
    if (!this.props.saldo.esCero()) {
      throw new CuentaConSaldoException(this.props.nombre, this.props.saldo);
    }
    this.props.activa = false;
    // Una cuenta que se va no puede seguir siendo el destino por defecto de
    // los cobros: la marca se suelta acá, no en cada caller.
    this.props.esPrincipal = false;
  }

  /** La marca de caja del día a día. La unicidad la sostiene el caso de uso. */
  marcarPrincipal(): void {
    if (!this.props.activa) {
      throw new CuentaInactivaException(this.props.nombre);
    }
    this.props.esPrincipal = true;
  }

  desmarcarPrincipal(): void {
    this.props.esPrincipal = false;
  }

  get esPrincipal(): boolean {
    return this.props.esPrincipal;
  }

  /** Cambia (o quita, con null) la categoría de uso. No toca plata: sin reglas extra. */
  cambiarCategoria(categoriaId: UniqueEntityId | null): void {
    this.props.categoriaId = categoriaId;
  }

  get categoriaId(): UniqueEntityId | null {
    return this.props.categoriaId;
  }

  /**
   * Los dos topes del cajón: con cuánto queda al cerrar (fondo fijo) y desde
   * cuánto conviene levantar plata (tope). `null` apaga cada uno por separado.
   *
   * NO mueven un peso: son referencias para que el sistema sugiera y avise.
   * Negativos no tienen sentido — un fondo fijo bajo cero no es nada.
   */
  ajustarTopesDelCajon(params: { fondoFijo?: Money | null; topeDeEfectivo?: Money | null }): void {
    if (params.fondoFijo !== undefined) {
      if (params.fondoFijo !== null && params.fondoFijo.esNegativo()) {
        throw new TopeDelCajonInvalidoException('fondo fijo');
      }
      this.props.fondoFijo = params.fondoFijo;
    }
    if (params.topeDeEfectivo !== undefined) {
      if (params.topeDeEfectivo !== null && params.topeDeEfectivo.esNegativo()) {
        throw new TopeDelCajonInvalidoException('tope de efectivo');
      }
      this.props.topeDeEfectivo = params.topeDeEfectivo;
    }
  }

  get fondoFijo(): Money | null {
    return this.props.fondoFijo;
  }

  get topeDeEfectivo(): Money | null {
    return this.props.topeDeEfectivo;
  }

  /** Reactiva una cuenta desactivada. Idempotente. */
  activar(): void {
    this.props.activa = true;
  }

  private static validarNombre(nombre: string): string {
    const limpio = (nombre ?? '').trim();
    if (limpio === '') {
      throw new NombreCuentaVacioException();
    }
    return limpio;
  }

  get nombre(): string {
    return this.props.nombre;
  }

  get tipo(): TipoCuenta {
    return this.props.tipo;
  }

  get saldo(): Money {
    return this.props.saldo;
  }

  get activa(): boolean {
    return this.props.activa;
  }

  /** De un local (la caja, la cuenta de una máquina) o del negocio entero. */
  get esDelLocal(): boolean {
    return this.props.delLocal ?? this.props.tipo.esCaja();
  }
}
