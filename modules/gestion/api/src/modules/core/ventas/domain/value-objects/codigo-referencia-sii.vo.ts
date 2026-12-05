import { ValueObject } from '@shared/domain/value-object';
import { CodigoReferenciaSiiInvalidoException } from '../../ventas.exceptions';

export type CodigoReferenciaSiiValor = 1 | 2 | 3;

interface Props {
  valor: CodigoReferenciaSiiValor;
}

export class CodigoReferenciaSii extends ValueObject<Props> {
  private constructor(props: Props) {
    super(props);
  }

  static anula(): CodigoReferenciaSii {
    return new CodigoReferenciaSii({ valor: 1 });
  }

  static corrigeTexto(): CodigoReferenciaSii {
    return new CodigoReferenciaSii({ valor: 2 });
  }

  static corrigeMontos(): CodigoReferenciaSii {
    return new CodigoReferenciaSii({ valor: 3 });
  }

  static desdeNumero(valor: number): CodigoReferenciaSii {
    if (valor !== 1 && valor !== 2 && valor !== 3) {
      throw new CodigoReferenciaSiiInvalidoException(valor);
    }
    return new CodigoReferenciaSii({ valor: valor as CodigoReferenciaSiiValor });
  }

  get valor(): CodigoReferenciaSiiValor {
    return this.props.valor;
  }
}
