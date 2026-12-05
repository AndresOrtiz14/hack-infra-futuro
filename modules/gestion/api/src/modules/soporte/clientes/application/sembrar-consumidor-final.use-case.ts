import { EventPublisher } from '@shared/application/event-publisher';
import { Cliente } from '../domain/entities/cliente.entity';
import { ClienteRepository } from '../domain/repositories/cliente.repository';

export interface SembrarConsumidorFinalOutput {
  id: string;
  /** true si se creó ahora; false si ya existía (RN-07: a lo más uno por tenant). */
  creado: boolean;
}

/**
 * Siembra la contraparte "Consumidor Final" del tenant (onboarding). RN-07:
 * idempotente — si ya existe, devuelve el existente sin crear otro.
 */
export class SembrarConsumidorFinalUseCase {
  constructor(
    private readonly clientes: ClienteRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(): Promise<SembrarConsumidorFinalOutput> {
    const existente = await this.clientes.buscarConsumidorFinal();
    if (existente != null) {
      return { id: existente.id.toString(), creado: false };
    }
    const consumidorFinal = Cliente.crearConsumidorFinal();
    await this.clientes.guardar(consumidorFinal);
    await this.publisher.publish(consumidorFinal.pullDomainEvents());
    return { id: consumidorFinal.id.toString(), creado: true };
  }
}
