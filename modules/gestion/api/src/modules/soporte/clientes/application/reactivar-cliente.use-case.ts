import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ClienteRepository } from '../domain/repositories/cliente.repository';
import { ClienteNoEncontradoException } from '../clientes.exceptions';

export interface ReactivarClienteInput {
  id: string;
}

export class ReactivarClienteUseCase {
  constructor(private readonly clientes: ClienteRepository) {}

  async execute(input: ReactivarClienteInput): Promise<void> {
    const cliente = await this.clientes.buscarPorId(UniqueEntityId.desde(input.id));
    if (cliente == null) {
      throw new ClienteNoEncontradoException(input.id);
    }
    cliente.activar(); // idempotente
    await this.clientes.guardar(cliente);
  }
}
