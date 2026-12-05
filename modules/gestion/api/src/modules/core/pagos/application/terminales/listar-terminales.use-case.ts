import { TerminalPosRepository } from '../../domain/repositories/terminal-pos.repository';
import { LecturaTerminal, lecturaDeTerminal } from './lectura-terminal';

export interface ListarTerminalesInput {
  /** Solo las de este local (lo que necesita el punto de venta al elegir su máquina). */
  sucursalId?: string;
}

/** Las máquinas del negocio, prendidas y apagadas. */
export class ListarTerminalesUseCase {
  constructor(private readonly terminales: TerminalPosRepository) {}

  async execute(input: ListarTerminalesInput = {}): Promise<LecturaTerminal[]> {
    const terminales = await this.terminales.listar();
    return terminales
      .filter((terminal) => input.sucursalId === undefined || terminal.sucursalId?.toString() === input.sucursalId)
      .map(lecturaDeTerminal);
  }
}
