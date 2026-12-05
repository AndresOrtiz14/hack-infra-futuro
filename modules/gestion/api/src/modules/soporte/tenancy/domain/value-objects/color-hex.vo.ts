import { ValueObject } from '@shared/domain/value-object';
import { ColorHexInvalidoException } from '../../tenancy.exceptions';

interface ColorHexProps {
  valor: string;
}

/**
 * Color hex #RRGGBB con validación FUERTE (RN-12): el valor se inyecta en
 * variables CSS del tema del tenant (`--accent`, gradient de marca, ver
 * es dato y no código), así que nada que no sea exactamente '#' + 6 hex puede pasar.
 * Se normaliza a mayúsculas para igualdad canónica.
 */
export class ColorHex extends ValueObject<ColorHexProps> {
  private static readonly FORMATO = /^#[0-9a-fA-F]{6}$/;

  private constructor(props: ColorHexProps) {
    super(props);
  }

  static crear(raw: string): ColorHex {
    const valor = (raw ?? '').trim();
    if (!ColorHex.FORMATO.test(valor)) {
      throw new ColorHexInvalidoException(raw);
    }
    return new ColorHex({ valor: valor.toUpperCase() });
  }

  get valor(): string {
    return this.props.valor;
  }

  override toString(): string {
    return this.props.valor;
  }
}
