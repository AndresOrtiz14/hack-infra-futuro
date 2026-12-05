import { ValueObject } from '@shared/domain/value-object';
import { EstadoCobroInvalidoException } from '../../tesoreria.exceptions';

export type CodigoEstadoCobro = 'borrador' | 'pagado' | 'anulado';

interface EstadoCobroProps {
  codigo: CodigoEstadoCobro;
}

/**
 * Ciclo de vida del cobro (la `OrdenPago` pendiente/pagada/anulada del Django):
 *
 *   borrador ──pagar──▶ pagado ──anular──▶ anulado
 *
 * Solo el borrador es editable. Las transiciones las decide el agregado Cobro;
 * este VO solo representa el estado y responde preguntas.
 */
export class EstadoCobro extends ValueObject<EstadoCobroProps> {
  static readonly BORRADOR = new EstadoCobro({ codigo: 'borrador' });
  static readonly PAGADO = new EstadoCobro({ codigo: 'pagado' });
  static readonly ANULADO = new EstadoCobro({ codigo: 'anulado' });

  private constructor(props: EstadoCobroProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): EstadoCobro {
    if (codigo === 'borrador') {
      return EstadoCobro.BORRADOR;
    }
    if (codigo === 'pagado') {
      return EstadoCobro.PAGADO;
    }
    if (codigo === 'anulado') {
      return EstadoCobro.ANULADO;
    }
    throw new EstadoCobroInvalidoException(codigo);
  }

  get codigo(): CodigoEstadoCobro {
    return this.props.codigo;
  }

  esBorrador(): boolean {
    return this.props.codigo === 'borrador';
  }

  esPagado(): boolean {
    return this.props.codigo === 'pagado';
  }

  esAnulado(): boolean {
    return this.props.codigo === 'anulado';
  }
}
