import { ValueObject } from '@shared/domain/value-object';
import { NombreUsuarioInvalidoException } from '../../identidad.exceptions';

interface NombreUsuarioProps {
  valor: string;
}

/**
 * Nombre de usuario del tenant: 3 a 30 caracteres, solo minúsculas,
 * dígitos y `.`, `_`, `-`. Se normaliza (trim + minúsculas) antes de validar,
 * así 'Tomas' y 'tomas' son el mismo usuario.
 */
export class NombreUsuario extends ValueObject<NombreUsuarioProps> {
  private static readonly PATRON = /^[a-z0-9._-]{3,30}$/;

  private constructor(props: NombreUsuarioProps) {
    super(props);
  }

  static crear(raw: string): NombreUsuario {
    const valor = (raw ?? '').trim().toLowerCase();
    if (!NombreUsuario.PATRON.test(valor)) {
      throw new NombreUsuarioInvalidoException(raw);
    }
    return new NombreUsuario({ valor });
  }

  get valor(): string {
    return this.props.valor;
  }

  override toString(): string {
    return this.valor;
  }
}
