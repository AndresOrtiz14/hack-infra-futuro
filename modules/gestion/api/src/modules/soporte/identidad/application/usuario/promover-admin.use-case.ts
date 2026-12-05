import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { UsuarioNoEncontradoException } from '../../identidad.exceptions';

export interface PromoverAdminInput {
  id: string;
}

export class PromoverAdminUseCase {
  constructor(private readonly usuarios: UsuarioRepository) {}

  async execute(input: PromoverAdminInput): Promise<void> {
    const usuario = await this.usuarios.buscarPorId(UniqueEntityId.desde(input.id));
    if (usuario == null) {
      throw new UsuarioNoEncontradoException(input.id);
    }
    usuario.promoverAAdmin(); // lanza si ya era admin
    await this.usuarios.guardar(usuario);
  }
}
