import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TerminalPosRepository } from '../../domain/repositories/terminal-pos.repository';
import { ConexionPosRepository } from '../../domain/repositories/conexion-pos.repository';
import { CuentaDeLaMaquinaPort } from '../ports/cuenta-de-la-maquina.port';
import { LocalesDelNegocioPort } from '../ports/locales-del-negocio.port';
import {
  ConexionNoDisponibleException,
  ConexionPosNoEncontradaException,
  LocalDeLaMaquinaNoEncontradoException,
  TerminalPosNoEncontradaException,
} from '../../pagos.exceptions';
import { LecturaTerminal, lecturaDeTerminal } from './lectura-terminal';

export interface EditarTerminalInput {
  terminalId: string;
  nombre?: string;
  sucursalId?: string;
  activa?: boolean;
}

/**
 * EDITAR, APAGAR Y VOLVER A PRENDER UNA MÁQUINA (M2-RF9).
 *
 * - Cambiar de local le cambia también la cuenta: lo que cobra entra en la
 *   cuenta del local donde está.
 * - Apagar es baja lógica: deja de recibir cobros y conserva su historia.
 * - Prender exige que su conexión no esté desconectada: una máquina sin cuenta
 *   en el proveedor no puede cobrar.
 */
export class EditarTerminalUseCase {
  constructor(
    private readonly terminales: TerminalPosRepository,
    private readonly conexiones: ConexionPosRepository,
    private readonly locales: LocalesDelNegocioPort,
    private readonly cuentas: CuentaDeLaMaquinaPort,
  ) {}

  async execute(input: EditarTerminalInput): Promise<LecturaTerminal> {
    const terminal = await this.terminales.buscarPorId(UniqueEntityId.desde(input.terminalId));
    if (terminal === null) {
      throw new TerminalPosNoEncontradaException(input.terminalId);
    }

    if (input.nombre !== undefined) {
      terminal.renombrar(input.nombre);
    }

    // El local que queda: el pedido, o el que ya tenía.
    const local = input.sucursalId ?? terminal.sucursalId?.toString() ?? null;
    const cambiaDeLocal = local !== null && terminal.sucursalId?.toString() !== local;
    // Las que vienen de antes de las conexiones no tienen cuenta: cualquier
    // edición se la asegura, para que lo que cobren tenga dónde entrar.
    if (local !== null && (cambiaDeLocal || terminal.cuentaId === null)) {
      if (!(await this.locales.existeAbierto(local))) {
        throw new LocalDeLaMaquinaNoEncontradoException();
      }
      const cuentaId = await this.cuentas.asegurar({
        clave: terminal.proveedor.clave,
        nombre: terminal.proveedor.nombreDeLaCuentaPorCobrar,
        sucursalId: local,
      });
      terminal.moverA(UniqueEntityId.desde(local), UniqueEntityId.desde(cuentaId));
    }

    if (input.activa === false) {
      terminal.darDeBaja();
    } else if (input.activa === true && !terminal.activa) {
      const conexion = await this.conexiones.buscarPorId(terminal.conexionId);
      if (conexion === null) {
        throw new ConexionPosNoEncontradaException();
      }
      if (conexion.estaDesconectada()) {
        throw new ConexionNoDisponibleException(conexion.proveedor.nombreVisible, 'desconectada', null);
      }
      terminal.reactivar();
    }

    await this.terminales.guardar(terminal);
    return lecturaDeTerminal(terminal);
  }
}
