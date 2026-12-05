import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ModuloSistema } from '../../domain/value-objects/modulo-sistema.vo';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { UsuarioNoEncontradoException } from '../../identidad.exceptions';

export interface OtorgarModulosInput {
  id: string;
  /** Claves de módulo a conceder. */
  modulos: string[];
}

export class OtorgarModulosUseCase {
  constructor(private readonly usuarios: UsuarioRepository) {}

  async execute(input: OtorgarModulosInput): Promise<void> {
    const usuario = await this.usuarios.buscarPorId(UniqueEntityId.desde(input.id));
    if (usuario == null) {
      throw new UsuarioNoEncontradoException(input.id);
    }
    usuario.otorgarModulos(ModuloSistema.desdeClaves(input.modulos));
    await this.usuarios.guardar(usuario);
  }
}
