import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TerminalPos } from '../../../domain/entities/terminal-pos.entity';
import { TerminalPosRepository } from '../../../domain/repositories/terminal-pos.repository';
import { MaquinaYaConectadaException } from '../../../pagos.exceptions';

/** Implementación en memoria de `TerminalPosRepository` (para los specs). */
export class InMemoryTerminalPosRepository extends InMemoryRepository<TerminalPos> implements TerminalPosRepository {
  /** Igual que el índice único del adapter real: una sola máquina activa por serial en la conexión. */
  override async guardar(terminal: TerminalPos): Promise<void> {
    const otraActiva = this.todos().find(
      (otra) =>
        !otra.id.equals(terminal.id) &&
        otra.activa &&
        terminal.activa &&
        otra.esLaMaquina(terminal.conexionId, terminal.serial),
    );
    if (otraActiva !== undefined) {
      throw new MaquinaYaConectadaException(null);
    }
    await super.guardar(terminal);
  }

  listar(): Promise<TerminalPos[]> {
    return Promise.resolve(this.todos());
  }

  listarPorConexion(conexionId: UniqueEntityId): Promise<TerminalPos[]> {
    return Promise.resolve(this.todos().filter((terminal) => terminal.conexionId.equals(conexionId)));
  }
}
