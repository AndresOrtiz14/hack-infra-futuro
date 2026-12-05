import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { ClienteRepository } from '../domain/repositories/cliente.repository';
import { ClienteNoEncontradoException, RutClienteDuplicadoException } from '../clientes.exceptions';

export interface AsignarRutClienteInput {
  id: string;
  /** null quita el RUT. */
  rut: string | null;
}

export class AsignarRutClienteUseCase {
  constructor(private readonly clientes: ClienteRepository) {}

  async execute(input: AsignarRutClienteInput): Promise<void> {
    const cliente = await this.clientes.buscarPorId(UniqueEntityId.desde(input.id));
    if (cliente == null) {
      throw new ClienteNoEncontradoException(input.id);
    }
    let rut: Rut | null = null;
    if (input.rut != null) {
      rut = Rut.crear(input.rut);
      const otro = await this.clientes.buscarPorRut(rut);
      if (otro != null && !otro.id.equals(cliente.id)) {
        throw new RutClienteDuplicadoException(rut.valor); // RN-06
      }
    }
    cliente.asignarRut(rut); // RN-03: el Consumidor Final no lleva RUT
    await this.clientes.guardar(cliente);
  }
}
