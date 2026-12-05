import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ModuloSistema } from '../../domain/value-objects/modulo-sistema.vo';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';

export interface VerificarAccesoInput {
  usuarioId: string;
  modulo: string;
}

/**
 * ¿Puede el usuario entrar a un módulo? Inactivo no accede; admin accede a todo;
 * el resto solo a sus módulos otorgados. Devuelve false si el usuario no existe.
 */
export class VerificarAccesoUseCase {
  constructor(private readonly usuarios: UsuarioRepository) {}

  async execute(input: VerificarAccesoInput): Promise<boolean> {
    const usuario = await this.usuarios.buscarPorId(UniqueEntityId.desde(input.usuarioId));
    if (usuario == null) {
      return false;
    }
    // Un módulo que salió del sistema (24-10-2026) ya no lo tiene nadie.
    const [modulo] = ModuloSistema.desdeClaves([input.modulo]);
    if (modulo === undefined) return false;
    return usuario.puedeAcceder(modulo);
  }
}
