import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { CobroRepository } from '../../domain/repositories/cobro.repository';
import { CobroNoEncontradoException } from '../../tesoreria.exceptions';

export interface AnularCobroInput {
  cobroId: string;
}

/** Anula un cobro pagado (publica cobro.anulado -> revertir en la cuenta). */
export class AnularCobroUseCase {
  constructor(
    private readonly cobros: CobroRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: AnularCobroInput): Promise<void> {
    const cobro = await this.cobros.buscarPorId(UniqueEntityId.desde(input.cobroId));
    if (cobro == null) {
      throw new CobroNoEncontradoException(input.cobroId);
    }
    cobro.anular(); // solo un cobro pagado se anula
    await this.cobros.guardar(cobro);
    await this.publisher.publish(cobro.pullDomainEvents());
  }
}
