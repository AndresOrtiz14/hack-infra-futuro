import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { NotaDebitoRepository } from '../../domain/repositories/nota-debito.repository';
import { NotaDebitoDTO, NotaDebitoMapper } from './nota-debito.mapper';

export class ConsultarNotaDebitoUseCase {
  constructor(private readonly notas: NotaDebitoRepository) {}

  async execute(notaDebitoId: string): Promise<NotaDebitoDTO | null> {
    const nota = await this.notas.buscarPorId(UniqueEntityId.desde(notaDebitoId));
    if (!nota) {
      return null;
    }
    return NotaDebitoMapper.aDTO(nota);
  }
}
