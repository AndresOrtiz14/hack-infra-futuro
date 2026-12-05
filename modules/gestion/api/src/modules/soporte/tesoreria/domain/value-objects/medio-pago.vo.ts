import { ValueObject } from '@shared/domain/value-object';
import { MedioPagoInvalidoException } from '../../tesoreria.exceptions';

export type CodigoMedioPago = 'efectivo' | 'transferencia' | 'debito' | 'credito' | 'cheque';

interface MedioPagoProps {
  codigo: CodigoMedioPago;
}

/**
 * Medio con que el cliente paga un cobro. Adaptación chilena de los
 * `TIPOS_PAGO_TESORERIA` del Django de referencia (transferencia, e-check,
 * cheque, efectivo): se suman débito y crédito, se elimina e-check.
 */
export class MedioPago extends ValueObject<MedioPagoProps> {
  static readonly EFECTIVO = new MedioPago({ codigo: 'efectivo' });
  static readonly TRANSFERENCIA = new MedioPago({ codigo: 'transferencia' });
  static readonly DEBITO = new MedioPago({ codigo: 'debito' });
  static readonly CREDITO = new MedioPago({ codigo: 'credito' });
  static readonly CHEQUE = new MedioPago({ codigo: 'cheque' });

  private constructor(props: MedioPagoProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): MedioPago {
    if (codigo === 'efectivo') {
      return MedioPago.EFECTIVO;
    }
    if (codigo === 'transferencia') {
      return MedioPago.TRANSFERENCIA;
    }
    if (codigo === 'debito') {
      return MedioPago.DEBITO;
    }
    if (codigo === 'credito') {
      return MedioPago.CREDITO;
    }
    if (codigo === 'cheque') {
      return MedioPago.CHEQUE;
    }
    throw new MedioPagoInvalidoException(codigo);
  }

  get codigo(): CodigoMedioPago {
    return this.props.codigo;
  }

  /** Útil para el arqueo: el efectivo es lo único que se cuenta a mano. */
  esEfectivo(): boolean {
    return this.props.codigo === 'efectivo';
  }
}
