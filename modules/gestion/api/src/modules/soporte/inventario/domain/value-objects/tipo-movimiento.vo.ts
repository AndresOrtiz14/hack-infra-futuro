import { ValueObject } from '@shared/domain/value-object';
import { TipoMovimientoInvalidoException } from '../../inventario.exceptions';

export type CodigoTipoMovimiento = 'entrada' | 'salida' | 'ajuste';

interface TipoMovimientoProps {
  codigo: CodigoTipoMovimiento;
}

/**
 * Tipo de movimiento de stock (misma lista cerrada que la referencia Django:
 * MovimientoStock.TIPOS): entrada suma, salida resta, ajuste fija el stock
 * contado y registra la diferencia.
 */
export class TipoMovimiento extends ValueObject<TipoMovimientoProps> {
  static readonly ENTRADA = new TipoMovimiento({ codigo: 'entrada' });
  static readonly SALIDA = new TipoMovimiento({ codigo: 'salida' });
  static readonly AJUSTE = new TipoMovimiento({ codigo: 'ajuste' });

  private constructor(props: TipoMovimientoProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): TipoMovimiento {
    switch (codigo) {
      case 'entrada':
        return TipoMovimiento.ENTRADA;
      case 'salida':
        return TipoMovimiento.SALIDA;
      case 'ajuste':
        return TipoMovimiento.AJUSTE;
      default:
        throw new TipoMovimientoInvalidoException(codigo);
    }
  }

  get codigo(): CodigoTipoMovimiento {
    return this.props.codigo;
  }

  esEntrada(): boolean {
    return this.props.codigo === 'entrada';
  }

  esSalida(): boolean {
    return this.props.codigo === 'salida';
  }

  esAjuste(): boolean {
    return this.props.codigo === 'ajuste';
  }
}
