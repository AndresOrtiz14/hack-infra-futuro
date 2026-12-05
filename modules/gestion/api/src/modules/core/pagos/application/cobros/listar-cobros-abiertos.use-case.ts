import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { IntentoCobroPosRepository } from '../../domain/repositories/intento-cobro-pos.repository';
import { LecturaCobroPos, LectorDeCobroPos } from '../lectura-cobro-pos';

export interface ListarCobrosAbiertosInput {
  terminalId: string;
}

/**
 * Los cobros vivos de una máquina, del más nuevo al más viejo. Es lo que usa el
 * punto de venta al abrirse para retomar el cobro que quedó andando (M1-RF7):
 * recargar la página no puede perder un cobro ni invitar a mandar otro.
 */
export class ListarCobrosAbiertosUseCase {
  constructor(
    private readonly intentos: IntentoCobroPosRepository,
    private readonly lector: LectorDeCobroPos,
  ) {}

  async execute(input: ListarCobrosAbiertosInput): Promise<LecturaCobroPos[]> {
    const vivos = await this.intentos.listarVivosDeLaMaquina(UniqueEntityId.desde(input.terminalId));
    return this.lector.leerVarios(vivos);
  }
}
