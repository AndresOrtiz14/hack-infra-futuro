import { ValueObject } from '@shared/domain/value-object';
import { EstadoSuscripcionInvalidoException } from '../../suscripciones.exceptions';

export type CodigoEstadoSuscripcion = 'pendiente' | 'activa' | 'cancelada' | 'con_problemas';

const CODIGOS: readonly CodigoEstadoSuscripcion[] = ['pendiente', 'activa', 'cancelada', 'con_problemas'];

interface EstadoSuscripcionProps {
  codigo: CodigoEstadoSuscripcion;
}

/**
 * En qué anda el cobro mensual con tarjeta de un negocio.
 *
 * - `pendiente`: pidió pagar y todavía no vuelve de inscribir la tarjeta.
 * - `activa`: la pasarela le cobra todos los meses y el último cobro salió.
 * - `con_problemas`: la pasarela intentó cobrar y la tarjeta lo rechazó. El
 *   negocio sigue andando hasta su `pagadoHasta` más la gracia (O3-CA3).
 * - `cancelada`: pidió cancelar. La pasarela ya no cobra el período siguiente;
 *   el plan sigue hasta `pagadoHasta`.
 */
export class EstadoSuscripcion extends ValueObject<EstadoSuscripcionProps> {
  static readonly PENDIENTE = new EstadoSuscripcion({ codigo: 'pendiente' });
  static readonly ACTIVA = new EstadoSuscripcion({ codigo: 'activa' });
  static readonly CANCELADA = new EstadoSuscripcion({ codigo: 'cancelada' });
  static readonly CON_PROBLEMAS = new EstadoSuscripcion({ codigo: 'con_problemas' });

  private constructor(props: EstadoSuscripcionProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): EstadoSuscripcion {
    if (!CODIGOS.includes(codigo as CodigoEstadoSuscripcion)) {
      throw new EstadoSuscripcionInvalidoException(codigo);
    }
    return new EstadoSuscripcion({ codigo: codigo as CodigoEstadoSuscripcion });
  }

  get codigo(): CodigoEstadoSuscripcion {
    return this.props.codigo;
  }

  /**
   * Si la pasarela le está cobrando (o intentando cobrar) todos los meses.
   *
   * Compara por valor y no por referencia: un estado leído de la base es un
   * objeto nuevo, y `estado === EstadoSuscripcion.ACTIVA` daría falso siempre.
   */
  estaCobrando(): boolean {
    return this.props.codigo === 'activa' || this.props.codigo === 'con_problemas';
  }

  esPendiente(): boolean {
    return this.props.codigo === 'pendiente';
  }

  esCancelada(): boolean {
    return this.props.codigo === 'cancelada';
  }

  tieneProblemas(): boolean {
    return this.props.codigo === 'con_problemas';
  }

  override toString(): string {
    return this.props.codigo;
  }
}
