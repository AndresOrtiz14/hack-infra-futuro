import { Entity } from '@shared/domain/entity';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { MontoImputacionInvalidoException } from '../../tesoreria.exceptions';

export interface ImputacionCobroProps {
  /** Referencia a la venta del módulo ventas — solo por id, nunca la entidad. */
  ventaId: UniqueEntityId;
  monto: Money;
}

/**
 * Entidad hija del agregado Cobro: cuánto de este cobro se imputa a una venta
 * concreta (la `ImputacionCobro` de `core/models.py` l.700-722 del Django).
 * Es la fuente de verdad para revertir un cobro anulado.
 *
 * Solo el agregado Cobro la crea; las reglas que necesitan contexto
 * (duplicados RN-08, pendiente RN-09) viven en el agregado.
 */
export class ImputacionCobro extends Entity<ImputacionCobroProps> {
  private constructor(props: ImputacionCobroProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /** RN-07: el monto imputado debe ser mayor que cero. */
  static crear(ventaId: UniqueEntityId, monto: Money): ImputacionCobro {
    if (monto.esCero() || monto.esNegativo()) {
      throw new MontoImputacionInvalidoException(monto);
    }
    return new ImputacionCobro({ ventaId, monto });
  }

  /** Rehidrata desde persistencia: sin validaciones (el estado guardado ya fue válido). */
  static desdePersistencia(props: ImputacionCobroProps, id: UniqueEntityId): ImputacionCobro {
    return new ImputacionCobro(props, id);
  }

  get ventaId(): UniqueEntityId {
    return this.props.ventaId;
  }

  get monto(): Money {
    return this.props.monto;
  }
}
