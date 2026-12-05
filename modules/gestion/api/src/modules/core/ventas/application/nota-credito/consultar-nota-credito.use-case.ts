import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { NotaCreditoRepository } from '../../domain/repositories/nota-credito.repository';
import { NotaCreditoDTO, NotaCreditoMapper } from './nota-credito.mapper';

export class ConsultarNotaCreditoUseCase {
  constructor(private readonly notas: NotaCreditoRepository) {}

  async execute(notaCreditoId: string): Promise<NotaCreditoDTO | null> {
    const nota = await this.notas.buscarPorId(UniqueEntityId.desde(notaCreditoId));
    if (!nota) {
      return null;
    }
    return NotaCreditoMapper.aDTO(nota);
  }
}
