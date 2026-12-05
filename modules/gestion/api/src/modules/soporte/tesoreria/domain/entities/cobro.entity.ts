import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { MedioPago } from '../value-objects/medio-pago.vo';
import { EstadoCobro } from '../value-objects/estado-cobro.vo';
import { PagoConMaquina } from '../value-objects/pago-con-maquina.vo';
import { ImputacionCobro } from './imputacion-cobro.entity';
import { CobroRegistradoEvent } from '../events/cobro-registrado.event';
import { CobroAnuladoEvent } from '../events/cobro-anulado.event';
import {
  ImputacionDuplicadaException,
  ImputacionExcedePendienteException,
  CobroNoModificableException,
  CobroSinImputacionesException,
  CobroYaPagadoException,
  CobroNoAnulableException,
} from '../../tesoreria.exceptions';

export interface CobroProps {
  /** Referencia al cliente del módulo clientes — solo por id. */
  clienteId: UniqueEntityId;
  /** Fecha del cobro declarada al crearlo (el negocio la elige, no el reloj). */
  fecha: Date;
  medioPago: MedioPago;
  /** Cuenta que recibirá la plata cuando el cobro se pague — solo por id. */
  cuentaDestinoId: UniqueEntityId;
  imputaciones: ImputacionCobro[];
  estado: EstadoCobro;
  /** Se fija al pagar (la `fecha_pagada` del Django); null en borrador. */
  fechaPago: Date | null;
  /**
   * Si la plata entró por la máquina integrada: de qué intento salió y lo que
   * la máquina contó de la tarjeta. `null` en todo cobro digitado a mano.
   */
  pagoConMaquina: PagoConMaquina | null;
}

export interface CrearCobroParams {
  clienteId: UniqueEntityId;
  fecha: Date;
  medioPago: MedioPago;
  cuentaDestinoId: UniqueEntityId;
  /**
   * Id fijado por el que llama, para que un reintento sea EL MISMO cobro.
   *
   * Lo usa el salón: si el wifi se corta justo al cobrar y el mozo toca otra
   * vez, la segunda llamada trae el mismo id y el sistema reconoce que esa
   * parte del pago ya entró, en vez de cobrarla dos veces.
   */
  id?: UniqueEntityId;
  /** Solo lo pone el cobro integrado, al aprobarse el intento en la máquina. */
  pagoConMaquina?: PagoConMaquina | null;
}

/**
 * Agregado Cobro (la `OrdenPago` de `core/models.py` l.644-699 del Django):
 * plata que un cliente paga y se imputa a una o más de sus ventas.
 *
 *   borrador ──pagar(hoy)──▶ pagado ──anular()──▶ anulado
 *
 * RN-14: el cobro NO toca la cuenta por sí mismo. Al pagarse registra
 * `cobro.registrado` y es la capa de aplicación la que acredita la cuenta
 * destino con `Cuenta.aplicarMovimiento(+total)` (y la debita al consumir
 * `cobro.anulado`). Así el saldo tiene un único punto de mutación (RN-02).
 */
export class Cobro extends AggregateRoot<CobroProps> {
  private constructor(props: CobroProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /** Nace en borrador, sin imputaciones y sin eventos (el negocio recién pasa al pagar). */
  static crear(params: CrearCobroParams): Cobro {
    return new Cobro(
      {
        clienteId: params.clienteId,
        fecha: params.fecha,
        medioPago: params.medioPago,
        cuentaDestinoId: params.cuentaDestinoId,
        imputaciones: [],
        estado: EstadoCobro.BORRADOR,
        fechaPago: null,
        pagoConMaquina: params.pagoConMaquina ?? null,
      },
      params.id,
    );
  }

  /** Rehidrata desde persistencia: sin eventos ni validaciones (el estado guardado ya fue válido). */
  static desdePersistencia(props: CobroProps, id: UniqueEntityId): Cobro {
    return new Cobro(props, id);
  }

  /**
   * Imputa parte del cobro a una venta. Contrato con application (RN-09):
   * `saldoPendienteDeEsaVenta` = total de la venta (módulo ventas) menos lo ya
   * cobrado por otros cobros (`CobroRepository.cobradoPara(ventaId)`) — el
   * dominio no puede calcularlo porque la venta vive en otro módulo.
   *
   * RN-10: solo en borrador. RN-07: monto > 0. RN-08: la venta no puede
   * repetirse en el mismo cobro. RN-09: monto ≤ pendiente.
   */
  agregarImputacion(ventaId: UniqueEntityId, monto: Money, saldoPendienteDeEsaVenta: Money): void {
    this.exigirBorrador();
    const imputacion = ImputacionCobro.crear(ventaId, monto);
    if (this.props.imputaciones.some((existente) => existente.ventaId.equals(ventaId))) {
      throw new ImputacionDuplicadaException(ventaId.toString());
    }
    if (monto.esMayorQue(saldoPendienteDeEsaVenta)) {
      throw new ImputacionExcedePendienteException(ventaId.toString(), monto, saldoPendienteDeEsaVenta);
    }
    this.props.imputaciones.push(imputacion);
  }

  /** RN-13: el total del cobro SIEMPRE se deriva de sus imputaciones. */
  total(): Money {
    return this.props.imputaciones.reduce(
      (acumulado, imputacion) => acumulado.sumar(imputacion.monto),
      Money.cero(),
    );
  }

  /**
   * RN-12: solo desde borrador. RN-11: exige al menos una imputación.
   * `hoy` la trae el llamador (reloj explícito); queda como fecha de pago.
   * Registra `cobro.registrado` para que application acredite la cuenta (RN-14).
   */
  pagar(hoy: Date): void {
    if (!this.props.estado.esBorrador()) {
      throw new CobroYaPagadoException(this.props.estado.codigo);
    }
    if (this.props.imputaciones.length === 0) {
      throw new CobroSinImputacionesException();
    }
    this.props.estado = EstadoCobro.PAGADO;
    this.props.fechaPago = hoy;
    this.record(
      new CobroRegistradoEvent(
        this.id.toString(),
        this.props.clienteId.toString(),
        this.props.cuentaDestinoId.toString(),
        this.props.medioPago.codigo,
        this.total().pesos,
        hoy,
        this.imputacionesParaEvento(),
      ),
    );
  }

  /**
   * RN-12: solo un cobro pagado se anula (la anulación es la reversa del
   * pago). Registra `cobro.anulado` con las imputaciones para que application
   * debite la cuenta y restituya el pendiente de cada venta.
   */
  anular(): void {
    if (!this.props.estado.esPagado()) {
      throw new CobroNoAnulableException(this.props.estado.codigo);
    }
    this.props.estado = EstadoCobro.ANULADO;
    this.record(
      new CobroAnuladoEvent(
        this.id.toString(),
        this.props.clienteId.toString(),
        this.props.cuentaDestinoId.toString(),
        this.total().pesos,
        this.imputacionesParaEvento(),
      ),
    );
  }

  private exigirBorrador(): void {
    if (!this.props.estado.esBorrador()) {
      throw new CobroNoModificableException(this.props.estado.codigo);
    }
  }

  private imputacionesParaEvento(): ReadonlyArray<{ ventaId: string; monto: number }> {
    return this.props.imputaciones.map((imputacion) => ({
      ventaId: imputacion.ventaId.toString(),
      monto: imputacion.monto.pesos,
    }));
  }

  get clienteId(): UniqueEntityId {
    return this.props.clienteId;
  }

  get fecha(): Date {
    return this.props.fecha;
  }

  get medioPago(): MedioPago {
    return this.props.medioPago;
  }

  get cuentaDestinoId(): UniqueEntityId {
    return this.props.cuentaDestinoId;
  }

  get estado(): EstadoCobro {
    return this.props.estado;
  }

  get fechaPago(): Date | null {
    return this.props.fechaPago;
  }

  get imputaciones(): ReadonlyArray<ImputacionCobro> {
    return this.props.imputaciones;
  }

  get pagoConMaquina(): PagoConMaquina | null {
    return this.props.pagoConMaquina;
  }
}
