import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { NotificacionRepository } from '../domain/repositories/notificacion.repository';
import { NotificacionNoEncontradaException } from '../notificaciones.exceptions';
import { AlcanceDelLector, lectorDesde } from './lector-de-avisos';

export interface MarcarNotificacionLeidaInput extends AlcanceDelLector {
  id: string;
  /** El usuario de la sesión: solo puede marcar las que le llegan a él o a todo el tenant. */
  usuarioId: string;
}

export class MarcarNotificacionLeidaUseCase {
  constructor(private readonly notificaciones: NotificacionRepository) {}

  async execute(input: MarcarNotificacionLeidaInput): Promise<void> {
    const notificacion = await this.notificaciones.buscarPorId(UniqueEntityId.desde(input.id));
    // La de otro usuario responde lo mismo que una que no existe: no se
    // confirma que exista algo que no le toca ver.
    const lector = lectorDesde(input);
    if (notificacion == null || !notificacion.esVisiblePara(lector)) {
      throw new NotificacionNoEncontradaException(input.id);
    }
    // Leída para ESTA persona: el aviso sigue en la campana de los demás.
    await this.notificaciones.marcarLeidaPor(notificacion, lector.usuarioId);
  }
}
