import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ConexionPosRepository } from '../../domain/repositories/conexion-pos.repository';
import { TerminalPosRepository } from '../../domain/repositories/terminal-pos.repository';
import { ConexionPosNoEncontradaException } from '../../pagos.exceptions';

/**
 * DESCONECTAR (M2-RF9): baja lógica de la conexión. Se borra la credencial y
 * se apagan sus máquinas, que conservan su historia de cobros. Volver a
 * conectar la misma cuenta de Mercado Pago recupera la conexión, pero las
 * máquinas se prenden una por una.
 */
export class DesconectarConexionUseCase {
  constructor(
    private readonly conexiones: ConexionPosRepository,
    private readonly terminales: TerminalPosRepository,
  ) {}

  async execute(input: { conexionId: string; ahora?: Date }): Promise<{ maquinasApagadas: number }> {
    const ahora = input.ahora ?? new Date();
    const conexionId = UniqueEntityId.desde(input.conexionId);
    const conexion = await this.conexiones.buscarPorId(conexionId);
    if (conexion === null) {
      throw new ConexionPosNoEncontradaException();
    }

    // Primero la credencial: si el proceso muere después, no queda una
    // conexión "desconectada" con la que se pueda seguir cobrando.
    if (!conexion.estaDesconectada()) {
      conexion.desconectar(ahora);
      await this.conexiones.guardar(conexion);
    }

    let maquinasApagadas = 0;
    for (const terminal of await this.terminales.listarPorConexion(conexionId)) {
      if (terminal.activa) {
        terminal.darDeBaja();
        await this.terminales.guardar(terminal);
        maquinasApagadas += 1;
      }
    }
    return { maquinasApagadas };
  }
}
