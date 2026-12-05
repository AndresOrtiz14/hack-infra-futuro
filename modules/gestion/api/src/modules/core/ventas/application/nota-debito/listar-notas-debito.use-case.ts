import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { NotaDebitoRepository } from '../../domain/repositories/nota-debito.repository';
import { NotaDebitoDTO, NotaDebitoMapper } from './nota-debito.mapper';

export interface ListarNotasDebitoInput {
  comprobanteId?: string;
}

export class ListarNotasDebitoUseCase {
  constructor(private readonly notas: NotaDebitoRepository) {}

  async execute(input: ListarNotasDebitoInput = {}): Promise<NotaDebitoDTO[]> {
    const comprobanteId = input.comprobanteId
      ? UniqueEntityId.desde(input.comprobanteId)
      : undefined;
    const lista = await this.notas.listar(comprobanteId);
    return lista.map((nd) => NotaDebitoMapper.aDTO(nd));
  }
}
