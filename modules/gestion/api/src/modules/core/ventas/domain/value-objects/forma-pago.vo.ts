import { FormaPagoInvalidaException } from '../../ventas.exceptions';

type FormaPagoTipo = 'contado' | 'credito' | 'sin_costo';

export class FormaPago {
  private constructor(public readonly valor: FormaPagoTipo) {}

  static contado(): FormaPago {
    return new FormaPago('contado');
  }

  static credito(): FormaPago {
    return new FormaPago('credito');
  }

  static sinCosto(): FormaPago {
    return new FormaPago('sin_costo');
  }

  static desdeString(valor: string): FormaPago {
    if (valor !== 'contado' && valor !== 'credito' && valor !== 'sin_costo') {
      throw new FormaPagoInvalidaException(valor);
    }
    return new FormaPago(valor as FormaPagoTipo);
  }

  esIgual(otra: FormaPago): boolean {
    return this.valor === otra.valor;
  }
}
