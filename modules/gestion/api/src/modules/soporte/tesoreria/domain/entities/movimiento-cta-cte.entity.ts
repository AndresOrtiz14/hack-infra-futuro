import { Entity } from '@shared/domain/entity';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TipoMovimientoCtaCte } from '../value-objects/tipo-movimiento-cta-cte.vo';
import { OrigenMovimientoCtaCte } from '../value-objects/origen-movimiento-cta-cte.vo';
import {
  MontoMovimientoCtaCteInvalidoException,
  ReferenciaMovimientoVaciaException,
} from '../../tesoreria.exceptions';

export interface MovimientoCtaCteProps {
  cuentaCorrienteId: UniqueEntityId;
  tipo: TipoMovimientoCtaCte;
  monto: Money;
  origen: OrigenMovimientoCtaCte;
  /** Id del documento que originó el movimiento (venta, NC, ND o Cobro). */
  referenciaId: string;
  fecha: Date;
}

/**
 * Entidad hija inmutable del agregado `CuentaCorrienteCliente`: el kardex
 * (RN-01 de spec.md) de cada alteración al `saldoDeudor`. Solo el agregado la
 * crea (vía `cargar`/`abonar`); nunca se edita ni se borra una vez guardada.
 */
export class MovimientoCtaCte extends Entity<MovimientoCtaCteProps> {
  private constructor(props: MovimientoCtaCteProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(params: {
    cuentaCorrienteId: UniqueEntityId;
    tipo: TipoMovimientoCtaCte;
    monto: Money;
    origen: OrigenMovimientoCtaCte;
    referenciaId: string;
    fecha: Date;
  }): MovimientoCtaCte {
    if (params.monto.esCero() || params.monto.esNegativo()) {
      throw new MontoMovimientoCtaCteInvalidoException(params.monto);
    }
    const referenciaId = (params.referenciaId ?? '').trim();
    if (referenciaId === '') {
      throw new ReferenciaMovimientoVaciaException();
    }
    return new MovimientoCtaCte({ ...params, referenciaId });
  }

  /** Rehidrata desde persistencia: sin validaciones (el estado guardado ya fue válido). */
  static desdePersistencia(props: MovimientoCtaCteProps, id: UniqueEntityId): MovimientoCtaCte {
    return new MovimientoCtaCte(props, id);
  }

  get cuentaCorrienteId(): UniqueEntityId {
    return this.props.cuentaCorrienteId;
  }

  get tipo(): TipoMovimientoCtaCte {
    return this.props.tipo;
  }

  get monto(): Money {
    return this.props.monto;
  }

  get origen(): OrigenMovimientoCtaCte {
    return this.props.origen;
  }

  get referenciaId(): string {
    return this.props.referenciaId;
  }

  get fecha(): Date {
    return this.props.fecha;
  }
}
