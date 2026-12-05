import { ValueObject } from '@shared/domain/value-object';
import { OrigenMovimientoCtaCteInvalidoException } from '../../tesoreria.exceptions';

export type CodigoOrigenMovimientoCtaCte = 'venta' | 'nc' | 'nd' | 'cobro' | 'anulacion' | 'ajuste';

interface OrigenMovimientoCtaCteProps {
  codigo: CodigoOrigenMovimientoCtaCte;
}

/**
 * Qué disparó el movimiento de la cuenta corriente del cliente (spec.md,
 * tabla "Eventos escuchados"): una venta emitida, una nota de crédito o
 * débito, un cobro aplicado, la reversa de cualquiera de los anteriores, o
 * un ajuste manual hecho por un usuario vía `CuentaCorrienteController`
 * (`POST /cuentas-corrientes/:clienteId/abonos`) fuera del flujo automático
 * de eventos.
 */
export class OrigenMovimientoCtaCte extends ValueObject<OrigenMovimientoCtaCteProps> {
  static readonly VENTA = new OrigenMovimientoCtaCte({ codigo: 'venta' });
  static readonly NOTA_CREDITO = new OrigenMovimientoCtaCte({ codigo: 'nc' });
  static readonly NOTA_DEBITO = new OrigenMovimientoCtaCte({ codigo: 'nd' });
  static readonly COBRO = new OrigenMovimientoCtaCte({ codigo: 'cobro' });
  static readonly ANULACION = new OrigenMovimientoCtaCte({ codigo: 'anulacion' });
  static readonly AJUSTE = new OrigenMovimientoCtaCte({ codigo: 'ajuste' });

  private constructor(props: OrigenMovimientoCtaCteProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): OrigenMovimientoCtaCte {
    switch (codigo) {
      case 'venta':
        return OrigenMovimientoCtaCte.VENTA;
      case 'nc':
        return OrigenMovimientoCtaCte.NOTA_CREDITO;
      case 'nd':
        return OrigenMovimientoCtaCte.NOTA_DEBITO;
      case 'cobro':
        return OrigenMovimientoCtaCte.COBRO;
      case 'anulacion':
        return OrigenMovimientoCtaCte.ANULACION;
      case 'ajuste':
        return OrigenMovimientoCtaCte.AJUSTE;
      default:
        throw new OrigenMovimientoCtaCteInvalidoException(codigo);
    }
  }

  get codigo(): CodigoOrigenMovimientoCtaCte {
    return this.props.codigo;
  }
}
