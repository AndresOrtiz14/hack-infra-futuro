import { ValueObject } from '@shared/domain/value-object';
import { EstadoTenantInvalidoException } from '../../tenancy.exceptions';

export type CodigoEstadoTenant = 'trial' | 'activo' | 'suspendido' | 'solo_lectura';

const CODIGOS_ESTADO: readonly CodigoEstadoTenant[] = [
  'trial',
  'activo',
  'suspendido',
  'solo_lectura',
];

interface EstadoTenantProps {
  codigo: CodigoEstadoTenant;
}

/**
 * Estado del ciclo de vida del tenant. Las transiciones válidas las decide
 * el agregado Tenant; este VO solo representa el valor.
 *
 * 'solo_lectura' es el estado post-trial: el tenant conserva sus datos y
 * puede mirarlos, pero no operar (el trial NUNCA borra datos).
 */
export class EstadoTenant extends ValueObject<EstadoTenantProps> {
  static readonly TRIAL = new EstadoTenant({ codigo: 'trial' });
  static readonly ACTIVO = new EstadoTenant({ codigo: 'activo' });
  static readonly SUSPENDIDO = new EstadoTenant({ codigo: 'suspendido' });
  static readonly SOLO_LECTURA = new EstadoTenant({ codigo: 'solo_lectura' });

  private constructor(props: EstadoTenantProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): EstadoTenant {
    if (!CODIGOS_ESTADO.includes(codigo as CodigoEstadoTenant)) {
      throw new EstadoTenantInvalidoException(codigo);
    }
    return new EstadoTenant({ codigo: codigo as CodigoEstadoTenant });
  }

  get codigo(): CodigoEstadoTenant {
    return this.props.codigo;
  }

  esTrial(): boolean {
    return this.props.codigo === 'trial';
  }

  esActivo(): boolean {
    return this.props.codigo === 'activo';
  }

  esSuspendido(): boolean {
    return this.props.codigo === 'suspendido';
  }

  esSoloLectura(): boolean {
    return this.props.codigo === 'solo_lectura';
  }

  override toString(): string {
    return this.props.codigo;
  }
}
