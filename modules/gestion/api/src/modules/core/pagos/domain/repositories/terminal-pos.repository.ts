import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TerminalPos } from '../entities/terminal-pos.entity';

export abstract class TerminalPosRepository {
  /**
   * Lanza `MaquinaYaConectadaException` si ya hay otra máquina ACTIVA con el
   * mismo serial en la misma conexión (lo sostiene un índice único).
   */
  abstract guardar(terminal: TerminalPos): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<TerminalPos | null>;
  abstract listar(): Promise<TerminalPos[]>;
  /** Las máquinas de una conexión, prendidas y apagadas. */
  abstract listarPorConexion(conexionId: UniqueEntityId): Promise<TerminalPos[]>;
}
