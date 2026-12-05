import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { RemitoRepository } from '../domain/repositories/remito.repository';
import { RemitoNoEncontradoException } from '../despacho.exceptions';
import { ItemRemitoInput, itemRemitoDesde } from './item-remito.input';

export interface AgregarItemRemitoInput {
  remitoId: string;
  item: ItemRemitoInput;
}

export class AgregarItemRemitoUseCase {
  constructor(private readonly remitos: RemitoRepository) {}

  async execute(input: AgregarItemRemitoInput): Promise<void> {
    const remito = await this.remitos.buscarPorId(UniqueEntityId.desde(input.remitoId));
    if (remito == null) {
      throw new RemitoNoEncontradoException(input.remitoId);
    }
    remito.agregarItem(itemRemitoDesde(input.item)); // solo en borrador
    await this.remitos.guardar(remito);
  }
}
