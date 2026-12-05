import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Email } from '@shared/domain/value-objects/email.vo';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { CambiosCliente, CambiosContacto } from '../domain/entities/cliente.entity';
import { ClienteRepository } from '../domain/repositories/cliente.repository';
import { ClienteNoEncontradoException, RutClienteDuplicadoException } from '../clientes.exceptions';

/**
 * Corrige la ficha de un cliente en UNA sola operación.
 *
 * Convención: campo ausente es "no lo toques"; `null` borra el dato. Sin esa
 * distinción, el formulario que solo quería corregir el giro le borraba al
 * cliente la razón social y la dirección, y el que corregía el teléfono le
 * borraba el correo.
 *
 * Todo junto y con un solo `guardar`: antes eran cuatro endpoints que el front
 * llamaba en paralelo, y como cada uno lee-modifica-guarda el cliente completo,
 * el último en terminar pisaba lo que habían escrito los otros.
 */
export interface CorregirClienteInput {
  id: string;
  nombre?: string;
  /** `null` le quita el RUT. Único por tenant (RN-06). */
  rut?: string | null;
  notas?: string;
  contacto?: {
    direccion?: string | null;
    telefono?: string | null;
    email?: string | null;
  };
  razonSocial?: string | null;
  giro?: string | null;
  direccion?: string | null;
  comuna?: string | null;
  ciudad?: string | null;
  /** La casilla de intercambio, donde recibe sus facturas. `null` o vacío la borra. */
  correoIntercambio?: string | null;
}

export class CorregirClienteUseCase {
  constructor(private readonly clientes: ClienteRepository) {}

  async execute(input: CorregirClienteInput): Promise<void> {
    const cliente = await this.clientes.buscarPorId(UniqueEntityId.desde(input.id));
    if (cliente == null) {
      throw new ClienteNoEncontradoException(input.id);
    }

    // El RUT primero: es lo único que puede chocar con OTRO cliente, y si va a
    // fallar tiene que fallar antes de tocar nada.
    if (input.rut !== undefined) {
      let rut: Rut | null = null;
      if (input.rut !== null && input.rut.trim() !== '') {
        rut = Rut.crear(input.rut);
        const otro = await this.clientes.buscarPorRut(rut);
        if (otro != null && !otro.id.equals(cliente.id)) {
          throw new RutClienteDuplicadoException(rut.valor); // RN-06
        }
      }
      cliente.asignarRut(rut); // RN-03: el Consumidor Final no lleva RUT
    }

    cliente.corregir({
      nombre: input.nombre,
      notas: input.notas,
      contacto: input.contacto !== undefined ? contactoDesde(input.contacto) : undefined,
      razonSocial: input.razonSocial,
      giro: input.giro,
      direccion: input.direccion,
      comuna: input.comuna,
      ciudad: input.ciudad,
      correoIntercambio:
        input.correoIntercambio === undefined
          ? undefined
          : input.correoIntercambio && input.correoIntercambio.trim() !== ''
            ? Email.crear(input.correoIntercambio)
            : null,
    });

    await this.clientes.guardar(cliente);
  }
}

/** Mantiene la distinción entre "no viene" y "viene vacío" al construir el Email. */
function contactoDesde(contacto: NonNullable<CorregirClienteInput['contacto']>): CambiosContacto {
  const cambios: CambiosContacto = {};
  if (contacto.direccion !== undefined) {
    cambios.direccion = contacto.direccion;
  }
  if (contacto.telefono !== undefined) {
    cambios.telefono = contacto.telefono;
  }
  if (contacto.email !== undefined) {
    // Vacío es "sacale el correo", no un Email inválido.
    cambios.email = contacto.email && contacto.email.trim() !== '' ? Email.crear(contacto.email) : null;
  }
  return cambios;
}

/** Reexportado para que el controller no tenga que importar del dominio. */
export type { CambiosCliente };
