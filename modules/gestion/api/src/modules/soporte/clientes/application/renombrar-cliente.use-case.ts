import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ClienteRepository } from '../domain/repositories/cliente.repository';
import { ClienteNoEncontradoException } from '../clientes.exceptions';

export interface RenombrarClienteInput {
  id: string;
  nuevoNombre: string;
}

export class RenombrarClienteUseCase {
  constructor(private readonly clientes: ClienteRepository) {}

  async execute(input: RenombrarClienteInput): Promise<void> {
    const cliente = await this.clientes.buscarPorId(UniqueEntityId.desde(input.id));
    if (cliente == null) {
      throw new ClienteNoEncontradoException(input.id);
    }
    cliente.renombrar(input.nuevoNombre); // RN-01: valida no-vacío
    await this.clientes.guardar(cliente);
  }
}
