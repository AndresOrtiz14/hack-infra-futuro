import { Logger } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TerminalPos } from '../../domain/entities/terminal-pos.entity';
import { ConexionPos } from '../../domain/entities/conexion-pos.entity';
import { ProveedorPos } from '../../domain/value-objects/proveedor-pos.vo';
import { TerminalPosRepository } from '../../domain/repositories/terminal-pos.repository';
import { CatalogoDeMaquinasDelProveedor } from '../../domain/ports/maquinas-del-proveedor.port';
import { ErrorDePagos, CredencialRechazadaException, TerminalPosNoEncontradaException } from '../../pagos.exceptions';
import { CredencialVigente } from '../conexiones/credencial-vigente';
import { CobroDePruebaPort } from '../ports/cobro-de-prueba.port';

/** El monto mínimo que acepta TUU por su API: la prueba no cobra más que eso. */
export const MONTO_DEL_COBRO_DE_PRUEBA = 100;

export interface ResultadoDeLaPrueba {
  ok: boolean;
  /** Qué pasó, o qué revisar, en palabras para el dueño. */
  detalle: string;
  /** Solo en TUU: el cobro de prueba, para seguirlo como cualquier cobro. */
  intentoId?: string;
}

/**
 * "PROBAR", EL PASO 3 (M2-RF6).
 *
 * - Mercado Pago: confirma que la máquina existe en la cuenta y está en modo
 *   integrado. No cobra nada.
 * - TUU: manda un cobro de $100 que el dueño rechaza en la máquina. Es la
 *   única forma de saber que la API key y la serie sirven.
 *
 * Nunca lanza por un problema de la conexión o del proveedor: la prueba está
 * para decir qué revisar, así que devuelve `ok: false` con el motivo.
 */
export class ProbarTerminalUseCase {
  private readonly logger = new Logger(ProbarTerminalUseCase.name);

  constructor(
    private readonly terminales: TerminalPosRepository,
    private readonly credenciales: CredencialVigente,
    private readonly maquinas: CatalogoDeMaquinasDelProveedor,
    private readonly cobroDePrueba: CobroDePruebaPort,
  ) {}

  async execute(input: { terminalId: string; ahora?: Date }): Promise<ResultadoDeLaPrueba> {
    const ahora = input.ahora ?? new Date();
    const terminal = await this.terminales.buscarPorId(UniqueEntityId.desde(input.terminalId));
    if (terminal === null) {
      throw new TerminalPosNoEncontradaException(input.terminalId);
    }
    if (!terminal.activa) {
      return { ok: false, detalle: `La máquina '${terminal.nombre}' está apagada. Préndela antes de probarla.` };
    }

    let conexion: ConexionPos;
    try {
      conexion = await this.credenciales.de(terminal.conexionId, ahora);
    } catch (error) {
      return this.fallo(error);
    }

    if (terminal.proveedor.equals(ProveedorPos.TUU)) {
      return this.probarConUnCobro(terminal);
    }
    // El servidor no llega a Getnet ni a Transbank: la prueba la hace la pantalla con el agente del local.
    if (terminal.proveedor.cobraPorElAgente()) {
      return {
        ok: false,
        detalle: 'Esta máquina se prueba desde el computador de la caja, donde está el agente.',
      };
    }
    return this.probarEnLaLista(terminal, conexion, ahora);
  }

  private async probarEnLaLista(terminal: TerminalPos, conexion: ConexionPos, ahora: Date): Promise<ResultadoDeLaPrueba> {
    const proveedor = terminal.proveedor.nombreVisible;
    try {
      const maquinas = await this.maquinas.para(terminal.proveedor).listar(conexion.secreto ?? '');
      const maquina = maquinas.find((m) => m.serial === terminal.serial);
      if (maquina === undefined) {
        return {
          ok: false,
          detalle: `No encontramos la máquina en tu cuenta de ${proveedor}. Revisa que esté asociada a la misma cuenta que conectaste.`,
        };
      }
      if (maquina.modo !== 'integrado') {
        return {
          ok: false,
          detalle: 'La máquina no está en modo integrado. Pásala a modo integrado desde la lista y reiníciala.',
        };
      }
      return { ok: true, detalle: 'La máquina está conectada y en modo integrado. Ya puedes cobrar con ella.' };
    } catch (error) {
      if (error instanceof CredencialRechazadaException) {
        await this.credenciales.registrarRechazo(conexion, error, ahora);
      }
      return this.fallo(error);
    }
  }

  private async probarConUnCobro(terminal: TerminalPos): Promise<ResultadoDeLaPrueba> {
    if (terminal.sucursalId === null) {
      return { ok: false, detalle: `Elige en qué local está '${terminal.nombre}' antes de probarla.` };
    }
    try {
      const mandado = await this.cobroDePrueba.mandar({
        terminalId: terminal.id.toString(),
        montoPesos: MONTO_DEL_COBRO_DE_PRUEBA,
        sucursalId: terminal.sucursalId.toString(),
      });
      if (mandado.estado === 'rechazado' || mandado.estado === 'cancelado') {
        return {
          ok: false,
          detalle: mandado.motivo ?? 'TUU no aceptó el cobro de prueba. Revisa la llave de la máquina y su serie.',
          intentoId: mandado.intentoId,
        };
      }
      return {
        ok: true,
        detalle: `Mandamos un cobro de prueba de $${MONTO_DEL_COBRO_DE_PRUEBA} a la máquina. Recházalo en la máquina: cuando aparezca rechazado, quedó conectada.`,
        intentoId: mandado.intentoId,
      };
    } catch (error) {
      return this.fallo(error);
    }
  }

  private fallo(error: unknown): ResultadoDeLaPrueba {
    if (error instanceof ErrorDePagos) {
      return { ok: false, detalle: error.message };
    }
    this.logger.error(`La prueba de la máquina falló sin explicación: ${(error as Error).message}`);
    return { ok: false, detalle: 'No pudimos probar la máquina. Intenta de nuevo en un rato.' };
  }
}
