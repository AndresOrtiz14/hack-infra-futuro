import { ValueObject } from '@shared/domain/value-object';
import { TipoMovimientoCtaCteInvalidoException } from '../../tesoreria.exceptions';

export type CodigoTipoMovimientoCtaCte = 'cargo' | 'abono';

interface TipoMovimientoCtaCteProps {
  codigo: CodigoTipoMovimientoCtaCte;
}

/**
 * Naturaleza de un movimiento en la cuenta corriente de un cliente (RN-01 de
 * spec.md): un cargo AUMENTA la deuda (venta, nota de débito), un abono la
 * REDUCE (cobro, nota de crédito, reversa de una venta anulada).
 */
export class TipoMovimientoCtaCte extends ValueObject<TipoMovimientoCtaCteProps> {
  static readonly CARGO = new TipoMovimientoCtaCte({ codigo: 'cargo' });
  static readonly ABONO = new TipoMovimientoCtaCte({ codigo: 'abono' });

  private constructor(props: TipoMovimientoCtaCteProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): TipoMovimientoCtaCte {
    if (codigo === 'cargo') {
      return TipoMovimientoCtaCte.CARGO;
    }
    if (codigo === 'abono') {
      return TipoMovimientoCtaCte.ABONO;
    }
    throw new TipoMovimientoCtaCteInvalidoException(codigo);
  }

  get codigo(): CodigoTipoMovimientoCtaCte {
    return this.props.codigo;
  }

  esCargo(): boolean {
    return this.props.codigo === 'cargo';
  }

  esAbono(): boolean {
    return this.props.codigo === 'abono';
  }
}
