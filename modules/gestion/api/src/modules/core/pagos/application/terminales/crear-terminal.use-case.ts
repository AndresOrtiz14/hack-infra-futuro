import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TerminalPos } from '../../domain/entities/terminal-pos.entity';
import { TerminalPosRepository } from '../../domain/repositories/terminal-pos.repository';
import { ConexionPosRepository } from '../../domain/repositories/conexion-pos.repository';
import { CuentaDeLaMaquinaPort } from '../ports/cuenta-de-la-maquina.port';
import { LocalesDelNegocioPort } from '../ports/locales-del-negocio.port';
import {
  ConexionPosNoEncontradaException,
  DireccionDeLaMaquinaInvalidaException,
  LocalDeLaMaquinaNoEncontradoException,
  MaquinaYaConectadaException,
} from '../../pagos.exceptions';

export interface CrearTerminalInput {
  /** Id puesto por la pantalla: repetir el pedido (doble clic) no crea otra. */
  id?: string;
  conexionId: string;
  serial: string;
  nombre: string;
  sucursalId: string;
  ahora?: Date;
}

/** Una IP o nombre del wifi del local, con puerto si no es el 8020: "192.168.1.50" o "192.168.1.50:8020". */
const DIRECCION_EN_LA_RED = /^[A-Za-z0-9][A-Za-z0-9.-]{0,52}(:\d{1,5})?$/;
/** El puerto de la máquina en el computador del agente: COM3, /dev/ttyACM0, o el simulador (tcp:127.0.0.1:9200). */
const PUERTO_DEL_COMPUTADOR =
  /^(COM\d{1,3}|\/dev\/[A-Za-z0-9._-]{1,40}|tcp:[A-Za-z0-9.-]{1,40}:\d{1,5})$/i;
/**
 * ELEGIR LA MÁQUINA Y PONERLE NOMBRE (M2-RF3 y RF5).
 *
 * La máquina cuelga de una conexión viva, queda en un local y, si es la primera
 * de ese proveedor en ese local, nace con su cuenta de caja ("Mercado Pago por
 * cobrar", M3-RF2). La cuenta la crea tesorería: acá solo se pide.
 */
export class CrearTerminalUseCase {
  constructor(
    private readonly terminales: TerminalPosRepository,
    private readonly conexiones: ConexionPosRepository,
    private readonly locales: LocalesDelNegocioPort,
    private readonly cuentas: CuentaDeLaMaquinaPort,
  ) {}

  async execute(input: CrearTerminalInput): Promise<{ id: string }> {
    const ahora = input.ahora ?? new Date();
    if (input.id !== undefined) {
      const existente = await this.terminales.buscarPorId(UniqueEntityId.desde(input.id));
      if (existente !== null) {
        return { id: existente.id.toString() };
      }
    }

    const conexion = await this.conexiones.buscarPorId(UniqueEntityId.desde(input.conexionId));
    if (conexion === null) {
      throw new ConexionPosNoEncontradaException();
    }
    conexion.exigirConectada(ahora);

    const escrita = input.serial.trim();
    // Getnet se agrega con su IP en el wifi del local y Transbank con su puerto en el computador de
    // la caja (29-10-2026): es a donde el agente le habla.
    const porCable = conexion.proveedor.vaPorCable();
    if (
      conexion.proveedor.cobraPorElAgente() &&
      !(porCable ? PUERTO_DEL_COMPUTADOR : DIRECCION_EN_LA_RED).test(escrita)
    ) {
      throw new DireccionDeLaMaquinaInvalidaException(porCable);
    }
    const serial = porCable && /^com/i.test(escrita) ? escrita.toUpperCase() : escrita;
    const yaEsta = (await this.terminales.listarPorConexion(conexion.id)).find(
      (terminal) => terminal.activa && terminal.esLaMaquina(conexion.id, serial),
    );
    if (yaEsta !== undefined) {
      throw new MaquinaYaConectadaException(yaEsta.nombre);
    }

    if (!(await this.locales.existeAbierto(input.sucursalId))) {
      throw new LocalDeLaMaquinaNoEncontradoException();
    }
    const cuentaId = await this.cuentas.asegurar({
      clave: conexion.proveedor.clave,
      nombre: conexion.proveedor.nombreDeLaCuentaPorCobrar,
      sucursalId: input.sucursalId,
    });

    const terminal = TerminalPos.conectar({
      id: input.id !== undefined ? UniqueEntityId.desde(input.id) : undefined,
      nombre: input.nombre,
      proveedor: conexion.proveedor,
      serial,
      conexionId: conexion.id,
      sucursalId: UniqueEntityId.desde(input.sucursalId),
      cuentaId: UniqueEntityId.desde(cuentaId),
    });
    await this.terminales.guardar(terminal);
    return { id: terminal.id.toString() };
  }
}
