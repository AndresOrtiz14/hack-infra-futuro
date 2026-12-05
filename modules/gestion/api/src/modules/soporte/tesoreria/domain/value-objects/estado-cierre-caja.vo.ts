import { ValueObject } from '@shared/domain/value-object';
import { EstadoCierreCajaInvalidoException } from '../../tesoreria.exceptions';

export type CodigoEstadoCierreCaja = 'abierto' | 'cerrado' | 'reemplazado';

interface EstadoCierreCajaProps {
  codigo: CodigoEstadoCierreCaja;
}

/**
 * Estado del cierre de caja diario:
 *
 *   abierto ──cerrar(resumen)──▶ cerrado (inmutable)
 *                                   │
 *                                   └──reabrir(clave, motivo)──▶ reemplazado
 *                                        (C5: el original queda tal cual y
 *                                         nace OTRO cierre abierto del mismo
 *                                         turno; nunca se edita ni se borra)
 *
 * Un `reemplazado` no cuenta para nada salvo mostrarse: ni en el descuadre
 * por persona, ni como "caja abierta", ni se vuelve a reabrir.
 */
export class EstadoCierreCaja extends ValueObject<EstadoCierreCajaProps> {
  static readonly ABIERTO = new EstadoCierreCaja({ codigo: 'abierto' });
  static readonly CERRADO = new EstadoCierreCaja({ codigo: 'cerrado' });
  static readonly REEMPLAZADO = new EstadoCierreCaja({ codigo: 'reemplazado' });

  private constructor(props: EstadoCierreCajaProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): EstadoCierreCaja {
    if (codigo === 'abierto') {
      return EstadoCierreCaja.ABIERTO;
    }
    if (codigo === 'cerrado') {
      return EstadoCierreCaja.CERRADO;
    }
    if (codigo === 'reemplazado') {
      return EstadoCierreCaja.REEMPLAZADO;
    }
    throw new EstadoCierreCajaInvalidoException(codigo);
  }

  get codigo(): CodigoEstadoCierreCaja {
    return this.props.codigo;
  }

  esAbierto(): boolean {
    return this.props.codigo === 'abierto';
  }

  /** Cerrado y vigente. Un reemplazado NO es "cerrado" a estos efectos: ya no representa el turno. */
  esCerrado(): boolean {
    return this.props.codigo === 'cerrado';
  }

  esReemplazado(): boolean {
    return this.props.codigo === 'reemplazado';
  }
}
