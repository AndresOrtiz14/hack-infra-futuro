import { ValueObject } from '@shared/domain/value-object';
import { TipoCuentaInvalidoException } from '../../tesoreria.exceptions';

export type CodigoTipoCuenta = 'caja' | 'banco' | 'billetera_digital';

interface TipoCuentaProps {
  codigo: CodigoTipoCuenta;
}

/**
 * Naturaleza de la cuenta de dinero: caja física, cuenta bancaria o billetera
 * digital (MACH, Tenpo, Mercado Pago…). En la referencia Django la `Cuenta`
 * no distinguía tipo; acá lo hace explícito para el cierre de caja y los
 * dashboards por tipo.
 */
export class TipoCuenta extends ValueObject<TipoCuentaProps> {
  static readonly CAJA = new TipoCuenta({ codigo: 'caja' });
  static readonly BANCO = new TipoCuenta({ codigo: 'banco' });
  static readonly BILLETERA_DIGITAL = new TipoCuenta({ codigo: 'billetera_digital' });

  private constructor(props: TipoCuentaProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): TipoCuenta {
    if (codigo === 'caja') {
      return TipoCuenta.CAJA;
    }
    if (codigo === 'banco') {
      return TipoCuenta.BANCO;
    }
    if (codigo === 'billetera_digital') {
      return TipoCuenta.BILLETERA_DIGITAL;
    }
    throw new TipoCuentaInvalidoException(codigo);
  }

  get codigo(): CodigoTipoCuenta {
    return this.props.codigo;
  }

  esCaja(): boolean {
    return this.props.codigo === 'caja';
  }
}
