import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ClienteRepository } from '../domain/repositories/cliente.repository';
import { ClienteNoEncontradoException } from '../clientes.exceptions';

export interface ActualizarNotasClienteInput {
  id: string;
  notas: string;
}

export class ActualizarNotasClienteUseCase {
  constructor(private readonly clientes: ClienteRepository) {}

  async execute(input: ActualizarNotasClienteInput): Promise<void> {
    const cliente = await this.clientes.buscarPorId(UniqueEntityId.desde(input.id));
    if (cliente == null) {
      throw new ClienteNoEncontradoException(input.id);
    }
    cliente.actualizarNotas(input.notas);
    await this.clientes.guardar(cliente);
  }
}
