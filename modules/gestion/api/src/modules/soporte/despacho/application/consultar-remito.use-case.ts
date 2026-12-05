import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { RemitoRepository } from '../domain/repositories/remito.repository';
import { RemitoDTO, mapRemitoDTO } from './remito-dto';

export interface ConsultarRemitoInput {
  id: string;
}

export class ConsultarRemitoUseCase {
  constructor(private readonly remitos: RemitoRepository) {}

  async execute(input: ConsultarRemitoInput): Promise<RemitoDTO | null> {
    const remito = await this.remitos.buscarPorId(UniqueEntityId.desde(input.id));
    return remito ? mapRemitoDTO(remito) : null;
  }
}
