import { ClienteRepository } from '../domain/repositories/cliente.repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ClienteNoEncontradoException } from '../clientes.exceptions';

export interface ActualizarDatosFiscalesDto {
  razonSocial?: string | null;
  giro?: string | null;
  direccion?: string | null;
  comuna?: string | null;
  ciudad?: string | null;
}

export class ActualizarDatosFiscalesClienteUseCase {
  constructor(private readonly clientes: ClienteRepository) {}

  async execute(clienteId: string, dto: ActualizarDatosFiscalesDto): Promise<void> {
    const cliente = await this.clientes.buscarPorId(UniqueEntityId.desde(clienteId));
    if (!cliente) {
      throw new ClienteNoEncontradoException(clienteId);
    }

    cliente.actualizarDatosFiscales(
      dto.razonSocial ?? null,
      dto.giro ?? null,
      dto.direccion ?? null,
      dto.comuna ?? null,
      dto.ciudad ?? null
    );

    await this.clientes.guardar(cliente);
  }
}
