import { ClienteRepository } from '../domain/repositories/cliente.repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DatosTributariosIncompletosException } from '../clientes.exceptions';

export interface DatosFiscalesCliente {
  rut: string | null;
  razonSocial: string;
  giro: string | null;
  direccion: string | null;
  comuna: string | null;
  ciudad: string | null;
}

export class ConsultarDatosFiscalesClienteUseCase {
  constructor(private readonly clientes: ClienteRepository) {}

  async execute(clienteId: string): Promise<DatosFiscalesCliente | null> {
    const cliente = await this.clientes.buscarPorId(UniqueEntityId.desde(clienteId));
    if (!cliente) return null;

    if (!cliente.esAptoParaFactura()) {
      throw new DatosTributariosIncompletosException(clienteId);
    }

    return {
      rut: cliente.rut?.valor ?? null,
      razonSocial: cliente.razonSocial,
      giro: cliente.giro,
      direccion: cliente.direccion,
      comuna: cliente.comuna,
      ciudad: cliente.ciudad,
    };
  }
}
