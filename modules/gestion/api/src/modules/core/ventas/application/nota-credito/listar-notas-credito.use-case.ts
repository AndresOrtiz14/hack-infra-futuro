import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { NotaCreditoRepository } from '../../domain/repositories/nota-credito.repository';
import { NotaCreditoDTO, NotaCreditoMapper } from './nota-credito.mapper';

export interface ListarNotasCreditoInput {
  comprobanteId?: string;
}

export class ListarNotasCreditoUseCase {
  constructor(private readonly notas: NotaCreditoRepository) {}

  async execute(input: ListarNotasCreditoInput = {}): Promise<NotaCreditoDTO[]> {
    const comprobanteId = input.comprobanteId
      ? UniqueEntityId.desde(input.comprobanteId)
      : undefined;
    const lista = await this.notas.listar(comprobanteId);
    return lista.map((nc) => NotaCreditoMapper.aDTO(nc));
  }
}
