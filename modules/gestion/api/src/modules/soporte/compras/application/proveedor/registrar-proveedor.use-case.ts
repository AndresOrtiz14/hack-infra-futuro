import { Email } from '@shared/domain/value-objects/email.vo';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { Proveedor } from '../../domain/entities/proveedor.entity';
import { DatosContacto } from '../../domain/value-objects/datos-contacto.vo';
import { ProveedorRepository } from '../../domain/repositories/proveedor.repository';
import {
  RutDeProveedorQuitadoException,
  RutProveedorDuplicadoException,
} from '../../compras.exceptions';

export interface ContactoInput {
  telefono?: string;
  email?: string | null;
  notas?: string;
}

export interface RegistrarProveedorInput {
  nombre: string;
  /** RN-02: opcional; si viene, el VO `Rut` lo valida (módulo 11). */
  rut?: string | null;
  contacto?: ContactoInput | null;
}

export interface RegistrarProveedorOutput {
  id: string;
}

/** Construye el VO de contacto desde primitivos (o null si no hay datos). */
export function contactoDesde(input?: ContactoInput | null): DatosContacto | null {
  if (input == null) {
    return null;
  }
  return DatosContacto.crear({
    telefono: input.telefono,
    email: input.email ? Email.crear(input.email) : null,
    notas: input.notas,
  });
}

/**
 * RN-01: nadie más en el negocio tiene ese RUT, ni en la lista ni quitado.
 *
 * Se pregunta ANTES de guardar para poder decir de quién es y qué hacer. El
 * índice único de la base sigue siendo la última palabra cuando dos personas
 * cargan al mismo proveedor a la vez, y el filtro HTTP también lo cuenta en
 * palabras (ver `CHOQUE_POR_INDICE`).
 *
 * `idPropio` es el proveedor que se está corrigiendo: su propio RUT no choca.
 * Y que venga dice que se está CORRIGIENDO y no creando, que cambia lo que se
 * le dice a la persona cuando el RUT es de un quitado (ver la excepción).
 */
export async function asegurarRutLibre(
  proveedores: ProveedorRepository,
  rut: Rut | null,
  idPropio?: string,
): Promise<void> {
  if (rut === null) {
    return;
  }
  const duenio = await proveedores.buscarPorRut(rut);
  if (duenio === null || duenio.id.toString() === idPropio) {
    return;
  }
  if (duenio.activo) {
    throw new RutProveedorDuplicadoException(rut.formateado, duenio);
  }
  throw new RutDeProveedorQuitadoException(rut.formateado, duenio, {
    corrigiendo: idPropio !== undefined,
  });
}

export class RegistrarProveedorUseCase {
  constructor(private readonly proveedores: ProveedorRepository) {}

  async execute(input: RegistrarProveedorInput): Promise<RegistrarProveedorOutput> {
    const proveedor = Proveedor.crear({
      nombre: input.nombre,
      rut: input.rut ? Rut.crear(input.rut) : null,
      datosContacto: contactoDesde(input.contacto),
    });
    await asegurarRutLibre(this.proveedores, proveedor.rut);
    await this.proveedores.guardar(proveedor);
    return { id: proveedor.id.toString() };
  }
}
