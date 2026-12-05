import { ValueObject } from '@shared/domain/value-object';
import { EstadoDteInvalidoException } from '../../fiscal.exceptions';


export type CodigoEstadoDte =
  | 'pendiente'
  | 'timbrado'
  | 'enviado'
  | 'aceptado'
  | 'aceptado_con_reparos'
  | 'rechazado';

interface EstadoDteProps {
  codigo: CodigoEstadoDte;
}

/**
 * Ciclo de vida de un DTE ante el SII (RN-04, RN-05):
 *
 *   pendiente ──timbrar──▶ timbrado ──enviar──▶ enviado ──resolver──▶ aceptado
 *                                                                  ├▶ aceptado_con_reparos
 *                                                                  └▶ rechazado
 *
 * Solo hacia adelante; los tres estados de la derecha son finales. Las
 * transiciones las decide el agregado DocumentoTributario; este VO solo
 * representa el estado y responde preguntas.
 */
export class EstadoDte extends ValueObject<EstadoDteProps> {
  static readonly PENDIENTE = new EstadoDte({ codigo: 'pendiente' });
  static readonly TIMBRADO = new EstadoDte({ codigo: 'timbrado' });
  static readonly ENVIADO = new EstadoDte({ codigo: 'enviado' });
  static readonly ACEPTADO = new EstadoDte({ codigo: 'aceptado' });
  static readonly ACEPTADO_CON_REPAROS = new EstadoDte({ codigo: 'aceptado_con_reparos' });
  static readonly RECHAZADO = new EstadoDte({ codigo: 'rechazado' });

  private constructor(props: EstadoDteProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): EstadoDte {
    switch (codigo) {
      case 'pendiente':
        return EstadoDte.PENDIENTE;
      case 'timbrado':
        return EstadoDte.TIMBRADO;
      case 'enviado':
        return EstadoDte.ENVIADO;
      case 'aceptado':
        return EstadoDte.ACEPTADO;
      case 'aceptado_con_reparos':
        return EstadoDte.ACEPTADO_CON_REPAROS;
      case 'rechazado':
        return EstadoDte.RECHAZADO;
      default:
        throw new EstadoDteInvalidoException(codigo);
    }
  }

  get codigo(): CodigoEstadoDte {
    return this.props.codigo;
  }

  esPendiente(): boolean {
    return this.props.codigo === 'pendiente';
  }

  esTimbrado(): boolean {
    return this.props.codigo === 'timbrado';
  }

  esEnviado(): boolean {
    return this.props.codigo === 'enviado';
  }

  /** aceptado, aceptado_con_reparos o rechazado: el SII ya se pronunció. */
  esFinal(): boolean {
    return (
      this.props.codigo === 'aceptado' ||
      this.props.codigo === 'aceptado_con_reparos' ||
      this.props.codigo === 'rechazado'
    );
  }

  esRechazado(): boolean {
    return this.props.codigo === 'rechazado';
  }

  esAceptado(): boolean {
    return this.props.codigo === 'aceptado' || this.props.codigo === 'aceptado_con_reparos';
  }
}
