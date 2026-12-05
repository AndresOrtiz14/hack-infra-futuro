import { ValueObject } from '@shared/domain/value-object';
import { EstadoRemitoInvalidoException } from '../../despacho.exceptions';

export type CodigoEstadoRemito = 'borrador' | 'emitido' | 'facturado' | 'anulado';

interface EstadoRemitoProps {
  codigo: CodigoEstadoRemito;
}

/**
 * Ciclo de vida del remito (guía de despacho):
 *
 *   borrador ──emitir──▶ emitido ──marcarFacturado──▶ facturado
 *                           │
 *                           └──anular──▶ anulado
 *
 * Ciclo SIMPLE a propósito: el circuito de recepción con estados
 * volvio/recibido del proyecto hermano argentino NO se porta (decisión
 * documentada en spec.md). Las transiciones las decide el agregado; este VO
 * solo representa el estado y responde preguntas.
 */
export class EstadoRemito extends ValueObject<EstadoRemitoProps> {
  static readonly BORRADOR = new EstadoRemito({ codigo: 'borrador' });
  static readonly EMITIDO = new EstadoRemito({ codigo: 'emitido' });
  static readonly FACTURADO = new EstadoRemito({ codigo: 'facturado' });
  static readonly ANULADO = new EstadoRemito({ codigo: 'anulado' });

  private static readonly TODOS: ReadonlyArray<EstadoRemito> = [
    EstadoRemito.BORRADOR,
    EstadoRemito.EMITIDO,
    EstadoRemito.FACTURADO,
    EstadoRemito.ANULADO,
  ];

  private constructor(props: EstadoRemitoProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): EstadoRemito {
    const encontrado = EstadoRemito.TODOS.find((estado) => estado.codigo === codigo);
    if (encontrado === undefined) {
      throw new EstadoRemitoInvalidoException(codigo);
    }
    return encontrado;
  }

  get codigo(): CodigoEstadoRemito {
    return this.props.codigo;
  }

  esBorrador(): boolean {
    return this.props.codigo === 'borrador';
  }

  esEmitido(): boolean {
    return this.props.codigo === 'emitido';
  }

  esFacturado(): boolean {
    return this.props.codigo === 'facturado';
  }

  esAnulado(): boolean {
    return this.props.codigo === 'anulado';
  }
}
