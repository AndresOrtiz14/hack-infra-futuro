import { TerminalPos } from '../../domain/entities/terminal-pos.entity';

/** Lo que ve la pantalla de una máquina. La credencial vive en la conexión y nunca sale. */
export interface LecturaTerminal {
  id: string;
  nombre: string;
  proveedor: string;
  serial: string;
  conexionId: string;
  sucursalId: string | null;
  cuentaId: string | null;
  activa: boolean;
}

export function lecturaDeTerminal(terminal: TerminalPos): LecturaTerminal {
  return {
    id: terminal.id.toString(),
    nombre: terminal.nombre,
    proveedor: terminal.proveedor.clave,
    serial: terminal.serial,
    conexionId: terminal.conexionId.toString(),
    sucursalId: terminal.sucursalId?.toString() ?? null,
    cuentaId: terminal.cuentaId?.toString() ?? null,
    activa: terminal.activa,
  };
}
