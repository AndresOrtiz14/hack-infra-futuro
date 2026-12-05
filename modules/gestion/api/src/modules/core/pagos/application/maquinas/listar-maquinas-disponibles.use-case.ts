import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ConexionPosRepository } from '../../domain/repositories/conexion-pos.repository';
import { TerminalPosRepository } from '../../domain/repositories/terminal-pos.repository';
import { CatalogoDeMaquinasDelProveedor } from '../../domain/ports/maquinas-del-proveedor.port';
import {
  ConexionPosNoEncontradaException,
  CredencialRechazadaException,
  NoSePuedeListarException,
} from '../../pagos.exceptions';
import { CredencialVigente } from '../conexiones/credencial-vigente';

export interface MaquinaDisponible {
  serial: string;
  modelo: string | null;
  serieEnLaEtiqueta: string;
  modo: 'integrado' | 'normal';
  /** Ya hay una máquina prendida con esa serie en esta conexión. */
  yaConectada: boolean;
}

/**
 * MERCADO PAGO, PASO 2 (M2-RF3): las máquinas de la cuenta, con su modo y si ya
 * están en HiGestio. TUU no deja listar: la pantalla pide la serie a mano.
 */
export class ListarMaquinasDisponiblesUseCase {
  constructor(
    private readonly conexiones: ConexionPosRepository,
    private readonly terminales: TerminalPosRepository,
    private readonly credenciales: CredencialVigente,
    private readonly maquinas: CatalogoDeMaquinasDelProveedor,
  ) {}

  async execute(input: { conexionId: string; ahora?: Date }): Promise<MaquinaDisponible[]> {
    const ahora = input.ahora ?? new Date();
    const conexionId = UniqueEntityId.desde(input.conexionId);
    const guardada = await this.conexiones.buscarPorId(conexionId);
    if (guardada === null) {
      throw new ConexionPosNoEncontradaException();
    }
    // Antes que la credencial: TUU, Getnet y Transbank no listan aunque la conexión esté perfecta.
    if (!guardada.proveedor.sePuedenListarLasMaquinas()) {
      throw new NoSePuedeListarException(guardada.proveedor.nombreVisible);
    }

    const conexion = await this.credenciales.de(conexionId, ahora);
    let maquinas;
    try {
      maquinas = await this.maquinas.para(conexion.proveedor).listar(conexion.secreto ?? '');
    } catch (error) {
      if (error instanceof CredencialRechazadaException) {
        await this.credenciales.registrarRechazo(conexion, error, ahora);
      }
      throw error;
    }

    const conectadas = (await this.terminales.listarPorConexion(conexion.id)).filter((terminal) => terminal.activa);
    return maquinas.map((maquina) => ({
      ...maquina,
      yaConectada: conectadas.some((terminal) => terminal.esLaMaquina(conexion.id, maquina.serial)),
    }));
  }
}
