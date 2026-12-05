import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { UsuarioNoEncontradoException } from '../../identidad.exceptions';

export interface DesactivarUsuarioInput {
  id: string;
  /** Quien lo hace: al dueño no lo desactiva nadie más. */
  actorId?: string | null;
}

/** Desactiva un usuario. El dominio impide dejar al tenant sin admins (último admin). */
export class DesactivarUsuarioUseCase {
  constructor(
    private readonly usuarios: UsuarioRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: DesactivarUsuarioInput): Promise<void> {
    const usuario = await this.usuarios.buscarPorId(UniqueEntityId.desde(input.id));
    if (usuario == null) {
      throw new UsuarioNoEncontradoException(input.id);
    }
    usuario.protegerAlDueno(input.actorId, 'desactivar su cuenta');
    const esUltimoAdminActivo = (await this.usuarios.contarAdminsActivos()) <= 1;
    usuario.desactivar(esUltimoAdminActivo);
    await this.usuarios.guardar(usuario);
    await this.publisher.publish(usuario.pullDomainEvents());
  }
}
