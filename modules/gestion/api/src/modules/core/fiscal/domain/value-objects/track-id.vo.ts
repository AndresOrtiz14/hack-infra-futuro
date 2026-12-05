import { ValueObject } from '@shared/domain/value-object';
import { TrackIdInvalidoException } from '../../fiscal.exceptions';


interface TrackIdProps {
  valor: string;
}

/**
 * Identificador que devuelve el SII al recibir un envío (un sobre). Con él se
 * consulta el estado del envío. Un sobre = un TrackId (RN-03).
 */
export class TrackId extends ValueObject<TrackIdProps> {
  private constructor(props: TrackIdProps) {
    super(props);
  }

  static crear(valor: string): TrackId {
    const limpio = (valor ?? '').trim();
    if (limpio === '') {
      throw new TrackIdInvalidoException(valor);
    }
    return new TrackId({ valor: limpio });
  }

  get valor(): string {
    return this.props.valor;
  }

  override toString(): string {
    return this.props.valor;
  }
}
