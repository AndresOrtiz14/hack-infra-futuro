import { Email } from '@shared/domain/value-objects/email.vo';
import { DatosContacto } from '../domain/value-objects/datos-contacto.vo';

export interface ContactoClienteInput {
  direccion?: string | null;
  telefono?: string | null;
  email?: string | null;
}

/** Construye el VO DatosContacto desde primitivos (vacío si no hay datos). */
export function contactoClienteDesde(input?: ContactoClienteInput | null): DatosContacto {
  if (input == null) {
    return DatosContacto.vacio();
  }
  return DatosContacto.crear({
    direccion: input.direccion,
    telefono: input.telefono,
    email: input.email ? Email.crear(input.email) : null,
  });
}
