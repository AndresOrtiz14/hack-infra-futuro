import { ValueObject } from '../value-object';
import { MontoInvalidoException } from '@shared/shared.exceptions';

interface MoneyProps {
  pesos: number;
}

/**
 * Dinero en CLP: SIEMPRE entero (el peso chileno no usa centavos).
 * Toda plata del dominio pasa por acá — nunca un number suelto.
 * Admite negativos (saldos, deltas de cuenta); son los agregados los que
 * deciden si un negativo es válido en su contexto.
 */
export class Money extends ValueObject<MoneyProps> {
  private constructor(props: MoneyProps) {
    super(props);
  }

  static desdePesos(pesos: number): Money {
    if (!Number.isFinite(pesos) || !Number.isInteger(pesos)) {
      throw new MontoInvalidoException(pesos);
    }
    return new Money({ pesos });
  }

  static cero(): Money {
    return new Money({ pesos: 0 });
  }

  get pesos(): number {
    return this.props.pesos;
  }

  sumar(otro: Money): Money {
    return new Money({ pesos: this.pesos + otro.pesos });
  }

  restar(otro: Money): Money {
    return new Money({ pesos: this.pesos - otro.pesos });
  }

  /** Multiplica por un factor (cantidad, tasa) y redondea al peso. */
  multiplicarPor(factor: number): Money {
    if (!Number.isFinite(factor)) {
      throw new MontoInvalidoException(factor);
    }
    return new Money({ pesos: Math.round(this.pesos * factor) });
  }

  negado(): Money {
    return new Money({ pesos: -this.pesos });
  }

  esCero(): boolean {
    return this.pesos === 0;
  }

  esNegativo(): boolean {
    return this.pesos < 0;
  }

  esMayorQue(otro: Money): boolean {
    return this.pesos > otro.pesos;
  }

  esMenorQue(otro: Money): boolean {
    return this.pesos < otro.pesos;
  }

  override toString(): string {
    return `$${this.pesos.toLocaleString('es-CL')}`;
  }

  /**
   * Sin esto, `JSON.stringify(money)` serializa el campo privado
   * `props` heredado de `ValueObject` tal cual — `{"props":{"pesos":123}}` —
   * porque `JSON.stringify` no conoce el getter público `pesos`. Un `Money`
   * embebido en un evento de dominio pasa por esa serialización cada vez que
   * el outbox lo guarda (`JSON.stringify`) y lo redespacha (`JSON.parse`):
   * el handler que reciba el evento por ese camino ve un objeto plano
   * `{ props: { pesos } }`, no una instancia de `Money`, y `.pesos` en ese
   * objeto plano da `undefined`. `toJSON()` es el hook que `JSON.stringify`
   * busca antes de serializar por defecto, así que con esto el resultado
   * pasa a ser `{"pesos":123}` — un shape que cualquier handler puede leer
   * con `.pesos` tanto si le llega el VO vivo (camino rápido, en proceso)
   * como si le llega el plain object rehidratado desde el outbox.
   */
  toJSON(): { pesos: number } {
    return { pesos: this.props.pesos };
  }
}
