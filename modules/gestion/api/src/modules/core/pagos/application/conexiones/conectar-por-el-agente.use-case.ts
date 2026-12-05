import { ConexionPos } from '../../domain/entities/conexion-pos.entity';
import { ConexionPosRepository } from '../../domain/repositories/conexion-pos.repository';
import { ProveedorPos } from '../../domain/value-objects/proveedor-pos.vo';
import { ProveedorNoDisponibleException, ProveedorNoSeConectaAsiException } from '../../pagos.exceptions';

/**
 * CONECTAR GETNET O TRANSBANK, de un toque (29-10-2026, traído del restaurant).
 *
 * No hay cuenta que autorizar ni credencial que pegar: la máquina se habla por
 * el agente instalado en el computador de la caja, y cada una se agrega con su
 * IP (Getnet, por el wifi) o con su puerto (Transbank, por el cable). Es una
 * conexión por proveedor: conectarla otra vez devuelve la que ya estaba.
 */
export class ConectarPorElAgenteUseCase {
  constructor(private readonly conexiones: ConexionPosRepository) {}

  async execute(input: { proveedor: string; ahora?: Date }): Promise<{ id: string }> {
    const proveedor = ProveedorPos.desdeClave(input.proveedor);
    if (!proveedor.cobraPorElAgente()) {
      throw new ProveedorNoSeConectaAsiException(proveedor.nombreVisible, 'de un toque');
    }
    const vigente = (await this.conexiones.listarVigentes()).find((c) =>
      c.proveedor.equals(proveedor),
    );
    if (vigente !== undefined) {
      return { id: vigente.id.toString() };
    }
    // La que ya estaba se devuelve arriba; una nueva no, mientras la marca no se
    // ofrezca (revisión del 28-11): sin poder cobrar, conectarla solo confunde.
    if (!proveedor.seOfreceParaConectar()) {
      throw new ProveedorNoDisponibleException(proveedor.nombreVisible);
    }
    const conexion = ConexionPos.conectarPorElAgente({
      proveedor,
      ahora: input.ahora ?? new Date(),
    });
    await this.conexiones.guardar(conexion);
    return { id: conexion.id.toString() };
  }
}
