import { ValueObject } from '../value-object';
import { EmailInvalidoException } from '@shared/shared.exceptions';

interface EmailProps {
  valor: string;
}

/** Email normalizado a minúsculas, validación estructural mínima. */
export class Email extends ValueObject<EmailProps> {
  private constructor(props: EmailProps) {
    super(props);
  }

  static crear(raw: string): Email {
    const valor = (raw ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor)) {
      throw new EmailInvalidoException(raw);
    }
    return new Email({ valor });
  }

  get valor(): string {
    return this.props.valor;
  }

  override toString(): string {
    return this.valor;
  }
}
