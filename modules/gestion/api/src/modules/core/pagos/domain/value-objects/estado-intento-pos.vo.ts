import { ValueObject } from '@shared/domain/value-object';
import { EstadoIntentoPosInvalidoException } from '../../pagos.exceptions';

export type CodigoEstadoIntentoPos =
  | 'pendiente'
  | 'en_terminal'
  | 'sin_respuesta'
  | 'aprobado'
  | 'rechazado'
  | 'cancelado'
  | 'expirado';

/**
 * Los estados en que el cobro sigue VIVO: todavía puede terminar en plata, así
 * que vale la pena preguntarle al proveedor y la venta no admite otro cobro.
 * Es la misma lista que usa el índice único de `1785600000000`.
 */
export const CODIGOS_VIVOS: readonly CodigoEstadoIntentoPos[] = [
  'pendiente',
  'en_terminal',
  'sin_respuesta',
  'expirado',
];

interface EstadoIntentoPosProps {
  codigo: CodigoEstadoIntentoPos;
}

/**
 * Ciclo de vida del intento de cobro en la máquina:
 *
 *   pendiente ──la máquina lo recibió──▶ en_terminal ──▶ aprobado | rechazado | cancelado
 *       │                                   ▲
 *       └──el envío no contestó──▶ sin_respuesta (se sigue preguntando)
 *
 *   cualquier vivo ──venció la espera──▶ expirado ──▶ aprobado | rechazado | cancelado
 *
 * - `pendiente`: guardado y saliendo hacia el proveedor. Dura lo que dura el envío.
 * - `sin_respuesta`: el envío se cortó o tardó. NO es un rechazo: la máquina
 *   puede tenerlo y el cliente puede estar pagando.
 * - `expirado`: la caja se cansó de esperar. Tampoco es final: si el proveedor
 *   después dice que se pagó, se pagó (M0-RN1).
 */
export class EstadoIntentoPos extends ValueObject<EstadoIntentoPosProps> {
  static readonly PENDIENTE = new EstadoIntentoPos({ codigo: 'pendiente' });
  static readonly EN_TERMINAL = new EstadoIntentoPos({ codigo: 'en_terminal' });
  static readonly SIN_RESPUESTA = new EstadoIntentoPos({ codigo: 'sin_respuesta' });
  static readonly APROBADO = new EstadoIntentoPos({ codigo: 'aprobado' });
  static readonly RECHAZADO = new EstadoIntentoPos({ codigo: 'rechazado' });
  static readonly CANCELADO = new EstadoIntentoPos({ codigo: 'cancelado' });
  static readonly EXPIRADO = new EstadoIntentoPos({ codigo: 'expirado' });

  private constructor(props: EstadoIntentoPosProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): EstadoIntentoPos {
    const conocidos: Record<CodigoEstadoIntentoPos, EstadoIntentoPos> = {
      pendiente: EstadoIntentoPos.PENDIENTE,
      en_terminal: EstadoIntentoPos.EN_TERMINAL,
      sin_respuesta: EstadoIntentoPos.SIN_RESPUESTA,
      aprobado: EstadoIntentoPos.APROBADO,
      rechazado: EstadoIntentoPos.RECHAZADO,
      cancelado: EstadoIntentoPos.CANCELADO,
      expirado: EstadoIntentoPos.EXPIRADO,
    };
    const estado = conocidos[codigo as CodigoEstadoIntentoPos];
    if (estado === undefined) {
      throw new EstadoIntentoPosInvalidoException(codigo);
    }
    return estado;
  }

  get codigo(): CodigoEstadoIntentoPos {
    return this.props.codigo;
  }

  /** Todavía puede terminar en plata: se le pregunta al proveedor y bloquea otro cobro de la venta. */
  estaVivo(): boolean {
    return CODIGOS_VIVOS.includes(this.props.codigo);
  }

  /** Ya no va a cambiar nunca. */
  esFinal(): boolean {
    return (
      this.props.codigo === 'aprobado' ||
      this.props.codigo === 'rechazado' ||
      this.props.codigo === 'cancelado'
    );
  }
}
