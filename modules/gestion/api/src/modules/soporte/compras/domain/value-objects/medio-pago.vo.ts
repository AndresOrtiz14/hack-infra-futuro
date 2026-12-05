import { ValueObject } from '@shared/domain/value-object';
import { MedioPagoInvalidoException } from '../../compras.exceptions';

export type CodigoMedioPago = 'efectivo' | 'transferencia' | 'tarjeta' | 'cheque';

interface MedioPagoProps {
  codigo: CodigoMedioPago;
}

/**
 * Medio de pago con que se paga una compra o un gasto.
 *
 * ⚠️ Duplicación CONSCIENTE entre contextos: tesoreria define su propio
 * MedioPago. No se comparte a propósito — cada bounded context evoluciona su
 * lista sin acoplar módulos (ver spec.md, RN-20). Lista chilena: no se porta
 * el 'e_check' argentino de la referencia Django (TIPOS_PAGO_TESORERIA) y se
 * agrega 'tarjeta'.
 */
export class MedioPago extends ValueObject<MedioPagoProps> {
  static readonly EFECTIVO = new MedioPago({ codigo: 'efectivo' });
  static readonly TRANSFERENCIA = new MedioPago({ codigo: 'transferencia' });
  static readonly TARJETA = new MedioPago({ codigo: 'tarjeta' });
  static readonly CHEQUE = new MedioPago({ codigo: 'cheque' });

  private constructor(props: MedioPagoProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): MedioPago {
    switch (codigo) {
      case 'efectivo':
        return MedioPago.EFECTIVO;
      case 'transferencia':
        return MedioPago.TRANSFERENCIA;
      case 'tarjeta':
        return MedioPago.TARJETA;
      case 'cheque':
        return MedioPago.CHEQUE;
      default:
        throw new MedioPagoInvalidoException(codigo);
    }
  }

  get codigo(): CodigoMedioPago {
    return this.props.codigo;
  }
}
