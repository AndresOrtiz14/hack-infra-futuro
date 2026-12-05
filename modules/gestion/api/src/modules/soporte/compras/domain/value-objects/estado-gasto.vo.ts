import { ValueObject } from '@shared/domain/value-object';
import { EstadoGastoInvalidoException } from '../../compras.exceptions';

export type CodigoEstadoGasto = 'registrado' | 'anulado';

interface EstadoGastoProps {
  codigo: CodigoEstadoGasto;
}

/**
 * Estado del gasto: nace registrado (ya pagado desde la cuenta) y solo puede
 * pasar a anulado. Sin estado intermedio 'pendiente': a diferencia de la
 * referencia Django, el gasto acá es un egreso ya efectuado — lo pendiente
 * de pago se modela con FacturaCompra.
 */
export class EstadoGasto extends ValueObject<EstadoGastoProps> {
  static readonly REGISTRADO = new EstadoGasto({ codigo: 'registrado' });
  static readonly ANULADO = new EstadoGasto({ codigo: 'anulado' });

  private constructor(props: EstadoGastoProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): EstadoGasto {
    switch (codigo) {
      case 'registrado':
        return EstadoGasto.REGISTRADO;
      case 'anulado':
        return EstadoGasto.ANULADO;
      default:
        throw new EstadoGastoInvalidoException(codigo);
    }
  }

  get codigo(): CodigoEstadoGasto {
    return this.props.codigo;
  }

  esRegistrado(): boolean {
    return this.props.codigo === 'registrado';
  }

  esAnulado(): boolean {
    return this.props.codigo === 'anulado';
  }
}
