import { ValueObject } from '@shared/domain/value-object';
import { PasswordHashVacioException } from '../../identidad.exceptions';

interface PasswordHashProps {
  valor: string;
}

/**
 * Hash de contraseña OPACO. El dominio nunca ve la contraseña en claro ni
 * sabe qué algoritmo se usó (bcrypt, argon2…): el hashing y la verificación
 * son responsabilidad de infraestructura. Acá solo se transporta el valor.
 */
export class PasswordHash extends ValueObject<PasswordHashProps> {
  private constructor(props: PasswordHashProps) {
    super(props);
  }

  static crear(valor: string): PasswordHash {
    if (typeof valor !== 'string' || valor.trim() === '') {
      throw new PasswordHashVacioException();
    }
    return new PasswordHash({ valor });
  }

  get valor(): string {
    return this.props.valor;
  }

  /** Redactado a propósito: que un log accidental no filtre el hash. */
  override toString(): string {
    return '[password-hash]';
  }
}
