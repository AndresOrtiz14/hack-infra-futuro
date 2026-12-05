import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { RemitoRepository } from '../domain/repositories/remito.repository';
import { RemitoNoEncontradoException } from '../despacho.exceptions';

export interface QuitarItemRemitoInput {
  remitoId: string;
  itemId: string;
}

export class QuitarItemRemitoUseCase {
  constructor(private readonly remitos: RemitoRepository) {}

  async execute(input: QuitarItemRemitoInput): Promise<void> {
    const remito = await this.remitos.buscarPorId(UniqueEntityId.desde(input.remitoId));
    if (remito == null) {
      throw new RemitoNoEncontradoException(input.remitoId);
    }
    remito.quitarItem(UniqueEntityId.desde(input.itemId)); // solo en borrador
    await this.remitos.guardar(remito);
  }
}
