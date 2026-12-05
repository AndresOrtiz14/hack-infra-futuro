import { ValueObject } from '@shared/domain/value-object';
import { EstadoComprobanteInvalidoException } from '../../ventas.exceptions';



export type CodigoEstadoComprobante = 'borrador' | 'emitida' | 'anulada' | 'congelada' | 'rechazada';

interface EstadoComprobanteProps {
  codigo: CodigoEstadoComprobante;
}

/**
 * Ciclo de vida de todo comprobante comercial (venta, NC, ND):
 *
 *   borrador ──emitir──▶ emitida ──congelar──▶ congelada
 *      │                    │
 *      │                    └────rechazar──▶ rechazada ──clonar──▶ (nuevo borrador)
 *      │
 *      └─────────anular──────▶ anulada 
 *
 * Solo el borrador es editable (RN-06). Las transiciones las deciden los
 * agregados; este VO solo representa el estado y responde preguntas.
 */
export class EstadoComprobante extends ValueObject<EstadoComprobanteProps> {
  static readonly BORRADOR = new EstadoComprobante({ codigo: 'borrador' });
  static readonly EMITIDA = new EstadoComprobante({ codigo: 'emitida' });
  static readonly ANULADA = new EstadoComprobante({ codigo: 'anulada' });
  static readonly CONGELADA = new EstadoComprobante({ codigo: 'congelada' });
  static readonly RECHAZADA = new EstadoComprobante({ codigo: 'rechazada' });

  private constructor(props: EstadoComprobanteProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): EstadoComprobante {
    switch (codigo) {
      case 'borrador': return EstadoComprobante.BORRADOR;
      case 'emitida': return EstadoComprobante.EMITIDA;
      case 'anulada': return EstadoComprobante.ANULADA;
      case 'congelada': return EstadoComprobante.CONGELADA;
      case 'rechazada': return EstadoComprobante.RECHAZADA;
      default: throw new EstadoComprobanteInvalidoException(codigo);
    }
  }

  get codigo(): CodigoEstadoComprobante {
    return this.props.codigo;
  }

  esBorrador(): boolean {
    return this.props.codigo === 'borrador';
  }

  esEmitida(): boolean {
    return this.props.codigo === 'emitida';
  }

  esAnulada(): boolean {
    return this.props.codigo === 'anulada';
  }

  esCongelada(): boolean {
    return this.props.codigo === 'congelada';
  }

  esRechazada(): boolean {
    return this.props.codigo === 'rechazada';
  }
}
