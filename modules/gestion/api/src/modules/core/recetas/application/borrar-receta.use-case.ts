import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { RecetaRepository } from '../domain/repositories/receta.repository';

export class BorrarRecetaUseCase {
  constructor(private readonly recetas: RecetaRepository) {}

  async execute(platoId: string): Promise<void> {
    await this.recetas.eliminarDePlato(UniqueEntityId.desde(platoId));
  }
}
