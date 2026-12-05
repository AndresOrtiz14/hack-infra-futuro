import { ValueObject } from '@shared/domain/value-object';
import { FolioInvalidoException } from '../../fiscal.exceptions';


interface FolioProps {
  valor: number;
}

/**
 * Folio del SII: el número correlativo con el que se timbra un DTE. Siempre
 * proviene de un CAF vigente (RN-02, RN-10); es un entero > 0.
 */
export class Folio extends ValueObject<FolioProps> {
  private constructor(props: FolioProps) {
    super(props);
  }

  static crear(valor: number): Folio {
    if (!Number.isInteger(valor) || valor <= 0) {
      throw new FolioInvalidoException(valor);
    }
    return new Folio({ valor });
  }

  get valor(): number {
    return this.props.valor;
  }

  override toString(): string {
    return String(this.props.valor);
  }
}
