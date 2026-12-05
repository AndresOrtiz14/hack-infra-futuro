import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Remito } from '../domain/entities/remito.entity';
import { RemitoRepository } from '../domain/repositories/remito.repository';
import { ItemRemitoInput, itemRemitoDesde } from './item-remito.input';

export interface CrearRemitoBorradorInput {
  clienteId: string;
  fecha: Date;
  items?: ItemRemitoInput[];
}

export interface CrearRemitoBorradorOutput {
  id: string;
}

/** Abre un remito en borrador (aún editable) para el despacho de mercadería. */
export class CrearRemitoBorradorUseCase {
  constructor(private readonly remitos: RemitoRepository) {}

  async execute(input: CrearRemitoBorradorInput): Promise<CrearRemitoBorradorOutput> {
    const remito = Remito.crear({
      clienteId: UniqueEntityId.desde(input.clienteId),
      fecha: input.fecha,
      items: (input.items ?? []).map(itemRemitoDesde),
    });
    await this.remitos.guardar(remito);
    return { id: remito.id.toString() };
  }
}
