import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { RemitoRepository } from '../domain/repositories/remito.repository';
import { RemitoNoEncontradoException } from '../despacho.exceptions';

export interface AnularRemitoInput {
  remitoId: string;
}

/** Anula un remito emitido (publica remito.anulado -> inventario repone stock). */
export class AnularRemitoUseCase {
  constructor(
    private readonly remitos: RemitoRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: AnularRemitoInput): Promise<void> {
    const remito = await this.remitos.buscarPorId(UniqueEntityId.desde(input.remitoId));
    if (remito == null) {
      throw new RemitoNoEncontradoException(input.remitoId);
    }
    remito.anular(); // solo un remito emitido se anula
    await this.remitos.guardar(remito);
    await this.publisher.publish(remito.pullDomainEvents());
  }
}
