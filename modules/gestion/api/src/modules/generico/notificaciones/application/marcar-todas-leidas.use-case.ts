import { NotificacionRepository } from '../domain/repositories/notificacion.repository';
import { AlcanceDelLector, lectorDesde } from './lector-de-avisos';

export interface MarcarTodasLeidasInput extends AlcanceDelLector {
  usuarioId: string;
}

/**
 * Marca como leídas, SOLO PARA ESTA PERSONA, todas las que ve: las suyas y las
 * del negocio. Antes el cajero apretaba "Marcar todas" y se las borraba al dueño.
 */
export class MarcarTodasLeidasUseCase {
  constructor(private readonly notificaciones: NotificacionRepository) {}

  async execute(input: MarcarTodasLeidasInput): Promise<void> {
    await this.notificaciones.marcarTodasLeidasPara(lectorDesde(input));
  }
}
