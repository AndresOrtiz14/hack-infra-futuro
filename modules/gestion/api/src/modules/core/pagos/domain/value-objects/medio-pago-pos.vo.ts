import { ValueObject } from '@shared/domain/value-object';
import { MedioPagoPosInvalidoException } from '../../pagos.exceptions';

export type ClaveMedioPagoPos = 'credito' | 'debito';

interface MedioPagoPosProps {
  clave: ClaveMedioPagoPos;
}

/**
 * Con qué se cobra EN LA TERMINAL. Es más chico que el `MedioPago` de
 * tesorería a propósito: a la máquina solo se le manda crédito o débito
 * (efectivo y transferencia no pasan por el POS).
 */
export class MedioPagoPos extends ValueObject<MedioPagoPosProps> {
  static readonly CREDITO = new MedioPagoPos({ clave: 'credito' });
  static readonly DEBITO = new MedioPagoPos({ clave: 'debito' });

  private constructor(props: MedioPagoPosProps) {
    super(props);
  }

  static desdeClave(clave: string): MedioPagoPos {
    if (clave === 'credito') {
      return MedioPagoPos.CREDITO;
    }
    if (clave === 'debito') {
      return MedioPagoPos.DEBITO;
    }
    throw new MedioPagoPosInvalidoException(clave);
  }

  get clave(): ClaveMedioPagoPos {
    return this.props.clave;
  }

  override toString(): string {
    return this.clave;
  }
}
