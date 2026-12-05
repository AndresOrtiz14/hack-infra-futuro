import { ValueObject } from '@shared/domain/value-object';
import { EstadoConexionPosInvalidoException } from '../../pagos.exceptions';

export type CodigoEstadoConexionPos = 'conectada' | 'vencida' | 'con_error' | 'desconectada';

interface EstadoConexionPosProps {
  codigo: CodigoEstadoConexionPos;
}

/**
 * En qué está la cuenta del negocio ante su proveedor:
 *
 * - `conectada`: se puede cobrar con sus máquinas.
 * - `vencida`: el permiso de Mercado Pago caducó y no se pudo renovar solo.
 *   Hay que volver a apretar "Conectar con Mercado Pago".
 * - `con_error`: el proveedor rechazó la credencial (el dueño quitó el permiso
 *   desde su cuenta, o la API key de TUU dejó de valer).
 * - `desconectada`: el dueño la desconectó. Es baja lógica: sus máquinas se
 *   apagan y la credencial se borra, pero la historia de cobros queda.
 */
export class EstadoConexionPos extends ValueObject<EstadoConexionPosProps> {
  static readonly CONECTADA = new EstadoConexionPos({ codigo: 'conectada' });
  static readonly VENCIDA = new EstadoConexionPos({ codigo: 'vencida' });
  static readonly CON_ERROR = new EstadoConexionPos({ codigo: 'con_error' });
  static readonly DESCONECTADA = new EstadoConexionPos({ codigo: 'desconectada' });

  private constructor(props: EstadoConexionPosProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): EstadoConexionPos {
    const conocidos: Record<CodigoEstadoConexionPos, EstadoConexionPos> = {
      conectada: EstadoConexionPos.CONECTADA,
      vencida: EstadoConexionPos.VENCIDA,
      con_error: EstadoConexionPos.CON_ERROR,
      desconectada: EstadoConexionPos.DESCONECTADA,
    };
    const estado = conocidos[codigo as CodigoEstadoConexionPos];
    if (estado === undefined) {
      throw new EstadoConexionPosInvalidoException(codigo);
    }
    return estado;
  }

  get codigo(): CodigoEstadoConexionPos {
    return this.props.codigo;
  }
}
