import { ValueObject } from '@shared/domain/value-object';

import { Folio } from './folio.vo';
import { RangoFoliosInvalidoException } from '../../fiscal.exceptions';

interface RangoFoliosProps {
  desde: number;
  hasta: number;
}

/**
 * Rango de folios [desde, hasta] autorizado por el SII en un CAF (RN-07).
 * Inclusivo en ambos extremos: cantidad() = hasta − desde + 1.
 */
export class RangoFolios extends ValueObject<RangoFoliosProps> {
  private constructor(props: RangoFoliosProps) {
    super(props);
  }

  static crear(desde: number, hasta: number): RangoFolios {
    if (!Number.isInteger(desde) || !Number.isInteger(hasta) || desde <= 0 || hasta < desde) {
      throw new RangoFoliosInvalidoException(desde, hasta);
    }
    return new RangoFolios({ desde, hasta });
  }

  get desde(): number {
    return this.props.desde;
  }

  get hasta(): number {
    return this.props.hasta;
  }

  contiene(folio: Folio): boolean {
    return folio.valor >= this.props.desde && folio.valor <= this.props.hasta;
  }

  cantidad(): number {
    return this.props.hasta - this.props.desde + 1;
  }

  override toString(): string {
    return `[${this.props.desde}, ${this.props.hasta}]`;
  }
}
