import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { UsuarioNoEncontradoException } from '../../identidad.exceptions';

export interface DegradarAdminInput {
  id: string;
  /** Quien lo hace: al dueño no le quita el rol nadie más. */
  actorId?: string | null;
}

/**
 * Quita el rol admin. El dominio impide degradar al último admin activo, y le
 * corta las sesiones: su token decía que podía mirar todos los locales.
 */
export class DegradarAdminUseCase {
  constructor(private readonly usuarios: UsuarioRepository) {}

  async execute(input: DegradarAdminInput, ahora: Date = new Date()): Promise<void> {
    const usuario = await this.usuarios.buscarPorId(UniqueEntityId.desde(input.id));
    if (usuario == null) {
      throw new UsuarioNoEncontradoException(input.id);
    }
    usuario.protegerAlDueno(input.actorId, 'quitarse el rol de administrador');
    const esUltimoAdminActivo = (await this.usuarios.contarAdminsActivos()) <= 1;
    usuario.degradar(esUltimoAdminActivo, ahora);
    await this.usuarios.guardar(usuario);
  }
}
