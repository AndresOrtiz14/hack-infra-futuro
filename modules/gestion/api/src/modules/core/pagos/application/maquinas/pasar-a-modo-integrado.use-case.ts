import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ConexionPosRepository } from '../../domain/repositories/conexion-pos.repository';
import { CatalogoDeMaquinasDelProveedor } from '../../domain/ports/maquinas-del-proveedor.port';
import {
  ConexionPosNoEncontradaException,
  CredencialRechazadaException,
  NoSePuedeCambiarElModoException,
} from '../../pagos.exceptions';
import { CredencialVigente } from '../conexiones/credencial-vigente';

/**
 * "PASAR A MODO INTEGRADO" (M2-RF3): Mercado Pago lo hace por API, y después
 * la máquina hay que reiniciarla. La respuesta lo dice para que la pantalla lo
 * pida.
 */
export class PasarAModoIntegradoUseCase {
  constructor(
    private readonly conexiones: ConexionPosRepository,
    private readonly credenciales: CredencialVigente,
    private readonly maquinas: CatalogoDeMaquinasDelProveedor,
  ) {}

  async execute(input: { conexionId: string; serial: string; ahora?: Date }): Promise<{ reiniciar: true }> {
    const ahora = input.ahora ?? new Date();
    const conexionId = UniqueEntityId.desde(input.conexionId);
    const guardada = await this.conexiones.buscarPorId(conexionId);
    if (guardada === null) {
      throw new ConexionPosNoEncontradaException();
    }
    if (!guardada.proveedor.sePuedenListarLasMaquinas()) {
      throw new NoSePuedeCambiarElModoException(guardada.proveedor.nombreVisible);
    }

    const conexion = await this.credenciales.de(conexionId, ahora);
    try {
      await this.maquinas.para(conexion.proveedor).pasarAModoIntegrado(conexion.secreto ?? '', input.serial.trim());
    } catch (error) {
      if (error instanceof CredencialRechazadaException) {
        await this.credenciales.registrarRechazo(conexion, error, ahora);
      }
      throw error;
    }
    return { reiniciar: true };
  }
}
