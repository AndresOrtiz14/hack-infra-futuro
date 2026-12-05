import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ClienteRepository } from '../domain/repositories/cliente.repository';
import { ClienteNoEncontradoException } from '../clientes.exceptions';
import { ClienteResumen, resumenDe } from './listar-clientes.use-case';

export class ConsultarClienteUseCase {
  constructor(private readonly clientes: ClienteRepository) {}

  /** 404 (ClienteNoEncontradoException) si el id no corresponde a ningún cliente del tenant. */
  async execute(id: string): Promise<ClienteResumen> {
    const cliente = await this.clientes.buscarPorId(UniqueEntityId.desde(id));
    if (cliente == null) {
      throw new ClienteNoEncontradoException(id);
    }
    return resumenDe(cliente);
  }
}
