import { Logger } from '@nestjs/common';
import { ConexionPosRepository } from '../../domain/repositories/conexion-pos.repository';
import { ContextoDeNegocioPort } from '../ports/contexto-de-negocio.port';
import { CredencialVigente } from './credencial-vigente';

export interface ResultadoDeLaRenovacion {
  renovadas: number;
  vencidas: number;
  fallidas: number;
}

/**
 * EL BARRIDO QUE RENUEVA LOS TOKENS (M2-RF2, "se renueva solo").
 *
 * La renovación al usar la conexión no alcanza para el negocio que no cobra con
 * tarjeta por un tiempo: su token vence callado y el día que vuelve, la máquina
 * no anda. Esto recorre las que vencen dentro del margen, en todos los
 * negocios, cada una dentro de su negocio. Una que falla no frena a las demás.
 */
export class RenovarConexionesPorVencerUseCase {
  private readonly logger = new Logger(RenovarConexionesPorVencerUseCase.name);

  constructor(
    private readonly conexiones: ConexionPosRepository,
    private readonly credenciales: CredencialVigente,
    private readonly contexto: ContextoDeNegocioPort,
    private readonly margenMs: number,
  ) {}

  async execute(input: { ahora?: Date } = {}): Promise<ResultadoDeLaRenovacion> {
    const ahora = input.ahora ?? new Date();
    const porVencer = await this.conexiones.listarPorVencerEnTodosLosNegocios(
      new Date(ahora.getTime() + this.margenMs),
    );

    const resultado: ResultadoDeLaRenovacion = { renovadas: 0, vencidas: 0, fallidas: 0 };
    for (const { negocioId, conexion } of porVencer) {
      try {
        const renovacion = await this.contexto.ejecutarEn(negocioId, () =>
          this.credenciales.renovar(conexion, ahora),
        );
        if (renovacion.resultado === 'renovada' || renovacion.resultado === 'renovada_por_otro') {
          resultado.renovadas += 1;
        } else if (renovacion.resultado === 'vencida') {
          resultado.vencidas += 1;
        } else {
          resultado.fallidas += 1;
        }
      } catch (error) {
        resultado.fallidas += 1;
        this.logger.error(
          `No se pudo renovar la conexión ${conexion.id.toString()} del negocio ${negocioId}: ${(error as Error).message}`,
        );
      }
    }
    return resultado;
  }
}
