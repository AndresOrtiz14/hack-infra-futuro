import { ConexionPosRepository } from '../../domain/repositories/conexion-pos.repository';
import { LecturaConexion, lecturaDeConexion } from './lectura-conexion';

/** Las cuentas del negocio en cada proveedor. Las desconectadas no se muestran. */
export class ListarConexionesUseCase {
  constructor(private readonly conexiones: ConexionPosRepository) {}

  async execute(input: { ahora?: Date } = {}): Promise<LecturaConexion[]> {
    const ahora = input.ahora ?? new Date();
    const vigentes = await this.conexiones.listarVigentes();
    return vigentes.map((conexion) => lecturaDeConexion(conexion, ahora));
  }
}
