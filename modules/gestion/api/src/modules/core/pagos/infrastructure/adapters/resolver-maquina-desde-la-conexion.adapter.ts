import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TerminalPos } from '../../domain/entities/terminal-pos.entity';
import { TerminalPosRepository } from '../../domain/repositories/terminal-pos.repository';
import { MaquinaResuelta, ResolverMaquinaPort } from '../../application/ports/resolver-maquina.port';
import { CredencialVigente } from '../../application/conexiones/credencial-vigente';
import { ConexionNoDisponibleException, ConexionPosNoEncontradaException } from '../../pagos.exceptions';

/**
 * LA MÁQUINA CON LA CREDENCIAL DE SU CONEXIÓN.
 *
 * La credencial ya no es de la máquina: sale de la conexión del negocio con el
 * proveedor (el token de Mercado Pago, renovado si está por vencer, o la API key
 * de TUU del comercio). Local y cuenta de caja salen de la máquina.
 *
 * Una conexión vencida, con error o desconectada devuelve la máquina SIN
 * credencial, en vez de lanzar: así un cobro nuevo se rechaza con "no tiene
 * conectada la cuenta de su proveedor", y un cobro vivo se sigue pudiendo
 * leer aunque ya no se le pueda preguntar al proveedor.
 */
@Injectable()
export class ResolverMaquinaDesdeLaConexionAdapter implements ResolverMaquinaPort {
  constructor(
    private readonly terminales: TerminalPosRepository,
    private readonly credenciales: CredencialVigente,
  ) {}

  async resolver(terminalId: string): Promise<MaquinaResuelta | null> {
    const terminal = await this.terminales.buscarPorId(UniqueEntityId.desde(terminalId));
    if (terminal === null) {
      return null;
    }
    return {
      terminalId: terminal.id.toString(),
      nombre: terminal.nombre,
      proveedor: terminal.proveedor.clave,
      serial: terminal.serial,
      credencial: await this.credencialDe(terminal),
      sucursalId: terminal.sucursalId?.toString() ?? null,
      cuentaId: terminal.cuentaId?.toString() ?? null,
      activa: terminal.activa,
    };
  }

  private async credencialDe(terminal: TerminalPos): Promise<string | null> {
    try {
      const conexion = await this.credenciales.de(terminal.conexionId, new Date());
      return conexion.secreto;
    } catch (error) {
      if (error instanceof ConexionNoDisponibleException || error instanceof ConexionPosNoEncontradaException) {
        return null;
      }
      throw error;
    }
  }
}
