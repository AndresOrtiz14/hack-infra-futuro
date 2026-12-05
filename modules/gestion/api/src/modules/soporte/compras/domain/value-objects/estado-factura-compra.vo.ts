import { ValueObject } from '@shared/domain/value-object';
import { EstadoFacturaCompraInvalidoException } from '../../compras.exceptions';

export type CodigoEstadoFacturaCompra = 'pendiente' | 'pagada' | 'anulada' | 'aplicada';

interface EstadoFacturaCompraProps {
  codigo: CodigoEstadoFacturaCompra;
}

/**
 * Estado de la factura de compra (misma lista cerrada que la referencia
 * Django FacturaCompra.ESTADOS). Pendiente es el único estado desde el que
 * se puede transicionar: pagar → pagada, anular → anulada. Ambos finales.
 */
export class EstadoFacturaCompra extends ValueObject<EstadoFacturaCompraProps> {
  static readonly PENDIENTE = new EstadoFacturaCompra({ codigo: 'pendiente' });
  static readonly PAGADA = new EstadoFacturaCompra({ codigo: 'pagada' });
  static readonly ANULADA = new EstadoFacturaCompra({ codigo: 'anulada' });
  /** La nota de crédito del proveedor: no se paga, se descuenta de lo que se le debe. */
  static readonly APLICADA = new EstadoFacturaCompra({ codigo: 'aplicada' });

  private constructor(props: EstadoFacturaCompraProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): EstadoFacturaCompra {
    switch (codigo) {
      case 'pendiente':
        return EstadoFacturaCompra.PENDIENTE;
      case 'pagada':
        return EstadoFacturaCompra.PAGADA;
      case 'anulada':
        return EstadoFacturaCompra.ANULADA;
      case 'aplicada':
        return EstadoFacturaCompra.APLICADA;
      default:
        throw new EstadoFacturaCompraInvalidoException(codigo);
    }
  }

  get codigo(): CodigoEstadoFacturaCompra {
    return this.props.codigo;
  }

  esPendiente(): boolean {
    return this.props.codigo === 'pendiente';
  }

  esPagada(): boolean {
    return this.props.codigo === 'pagada';
  }

  esAnulada(): boolean {
    return this.props.codigo === 'anulada';
  }
}
