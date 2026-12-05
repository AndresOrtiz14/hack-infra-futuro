import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { ClienteRepository } from '../domain/repositories/cliente.repository';
import { ClienteNoEncontradoException } from '../clientes.exceptions';

export interface DesactivarClienteInput {
  id: string;
}

export class DesactivarClienteUseCase {
  constructor(
    private readonly clientes: ClienteRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: DesactivarClienteInput): Promise<void> {
    const cliente = await this.clientes.buscarPorId(UniqueEntityId.desde(input.id));
    if (cliente == null) {
      throw new ClienteNoEncontradoException(input.id);
    }
    cliente.desactivar(); // RN-04: el Consumidor Final no se desactiva; idempotente
    await this.clientes.guardar(cliente);
    await this.publisher.publish(cliente.pullDomainEvents());
  }
}
