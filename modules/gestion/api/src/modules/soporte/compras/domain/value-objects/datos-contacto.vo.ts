import { ValueObject } from '@shared/domain/value-object';
import { Email } from '@shared/domain/value-objects/email.vo';

interface DatosContactoProps {
  telefono: string;
  email: Email | null;
  notas: string;
}

/**
 * Datos de contacto del proveedor (teléfono, email, notas), todos opcionales.
 * El email válido lo garantiza el VO Email de @shared; teléfono y notas son
 * texto libre recortado. Igualdad estructural: dos contactos con los mismos
 * datos son el mismo contacto.
 */
export class DatosContacto extends ValueObject<DatosContactoProps> {
  private constructor(props: DatosContactoProps) {
    super(props);
  }

  static crear(props: { telefono?: string; email?: Email | null; notas?: string }): DatosContacto {
    return new DatosContacto({
      telefono: (props.telefono ?? '').trim(),
      email: props.email ?? null,
      notas: (props.notas ?? '').trim(),
    });
  }

  get telefono(): string {
    return this.props.telefono;
  }

  get email(): Email | null {
    return this.props.email;
  }

  get notas(): string {
    return this.props.notas;
  }
}
