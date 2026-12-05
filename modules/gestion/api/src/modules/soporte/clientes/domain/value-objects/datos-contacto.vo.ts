import { ValueObject } from '@shared/domain/value-object';
import { Email } from '@shared/domain/value-objects/email.vo';

interface DatosContactoProps {
  direccion: string | null;
  telefono: string | null;
  email: Email | null;
}

export interface CrearDatosContactoParams {
  direccion?: string | null;
  telefono?: string | null;
  email?: Email | null;
}

/**
 * Datos de contacto del cliente: dirección, teléfono y email, todos opcionales
 * (en la referencia Django los tres campos de Empresa admiten blank).
 * Strings vacíos o con puros espacios se normalizan a null.
 */
export class DatosContacto extends ValueObject<DatosContactoProps> {
  private constructor(props: DatosContactoProps) {
    super(props);
  }

  static crear(params: CrearDatosContactoParams = {}): DatosContacto {
    return new DatosContacto({
      direccion: DatosContacto.normalizar(params.direccion),
      telefono: DatosContacto.normalizar(params.telefono),
      email: params.email ?? null,
    });
  }

  /** Contacto sin ningún dato (default de clientes nuevos y del Consumidor Final). */
  static vacio(): DatosContacto {
    return DatosContacto.crear();
  }

  private static normalizar(valor?: string | null): string | null {
    const limpio = (valor ?? '').trim();
    return limpio === '' ? null : limpio;
  }

  get direccion(): string | null {
    return this.props.direccion;
  }

  get telefono(): string | null {
    return this.props.telefono;
  }

  get email(): Email | null {
    return this.props.email;
  }

  get estaVacio(): boolean {
    return this.props.direccion === null && this.props.telefono === null && this.props.email === null;
  }
}
