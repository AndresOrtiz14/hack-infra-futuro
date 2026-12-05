import { ValueObject } from '../value-object';
import { Money } from './money.vo';
import { TasaIvaInvalidaException } from '@shared/shared.exceptions';

export type CodigoTasaIva = '19' | '0';

interface TasaIvaProps {
  codigo: CodigoTasaIva;
}

/**
 * IVA chileno: tasa única 19% o exento ('0'). Los códigos son strings
 * estables (mismo criterio que la referencia Django) para sobrevivir a
 * persistencia y APIs sin ambigüedad de floats.
 */
export class TasaIva extends ValueObject<TasaIvaProps> {
  static readonly IVA_19 = new TasaIva({ codigo: '19' });
  static readonly EXENTO = new TasaIva({ codigo: '0' });

  private constructor(props: TasaIvaProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): TasaIva {
    if (codigo === '19') {
      return TasaIva.IVA_19;
    }
    if (codigo === '0') {
      return TasaIva.EXENTO;
    }
    throw new TasaIvaInvalidaException(codigo);
  }

  get codigo(): CodigoTasaIva {
    return this.props.codigo;
  }

  get porcentaje(): number {
    return this.props.codigo === '19' ? 19 : 0;
  }

  esExenta(): boolean {
    return this.props.codigo === '0';
  }

  /** IVA que corresponde a un neto dado, redondeado al peso. */
  montoIvaSobre(neto: Money): Money {
    return neto.multiplicarPor(this.porcentaje / 100);
  }
}
