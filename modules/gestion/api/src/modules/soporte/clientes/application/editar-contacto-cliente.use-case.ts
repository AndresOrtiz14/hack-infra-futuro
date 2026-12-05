import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ClienteRepository } from '../domain/repositories/cliente.repository';
import { ClienteNoEncontradoException } from '../clientes.exceptions';
import { ContactoClienteInput, contactoClienteDesde } from './cliente-contacto.input';

export interface EditarContactoClienteInput {
  id: string;
  contacto: ContactoClienteInput | null;
}

export class EditarContactoClienteUseCase {
  constructor(private readonly clientes: ClienteRepository) {}

  async execute(input: EditarContactoClienteInput): Promise<void> {
    const cliente = await this.clientes.buscarPorId(UniqueEntityId.desde(input.id));
    if (cliente == null) {
      throw new ClienteNoEncontradoException(input.id);
    }
    cliente.actualizarContacto(contactoClienteDesde(input.contacto));
    await this.clientes.guardar(cliente);
  }
}
