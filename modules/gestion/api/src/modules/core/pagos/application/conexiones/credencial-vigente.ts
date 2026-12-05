import { Logger } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ConexionPos } from '../../domain/entities/conexion-pos.entity';
import { ConexionPosRepository } from '../../domain/repositories/conexion-pos.repository';
import { CatalogoDeAutorizaciones } from '../../domain/ports/autorizacion-oauth.port';
import {
  ConexionModificadaEnParaleloException,
  ConexionPosNoEncontradaException,
  CredencialRechazadaException,
} from '../../pagos.exceptions';

/**
 * Cuánto antes de que venza se renueva el token de Mercado Pago. Dura 180 días:
 * con 30 de margen, el barrido diario tiene un mes de intentos antes de que el
 * negocio se quede sin poder cobrar.
 */
export const MARGEN_DE_RENOVACION_MS = 30 * 24 * 60 * 60 * 1_000;

/** Qué pasó al intentar renovar, para el barrido y los tests. */
export interface Renovacion {
  conexion: ConexionPos;
  resultado: 'renovada' | 'renovada_por_otro' | 'vencida' | 'sin_respuesta' | 'sin_renovacion';
}

function refreshTokenDe(conexion: ConexionPos): string | null {
  const credencial = conexion.credencial;
  return credencial.tipo === 'oauth' ? credencial.refreshToken : null;
}

/**
 * LA CONEXIÓN LISTA PARA HABLARLE AL PROVEEDOR.
 *
 * Todo lo que necesita la credencial (cobrar, listar máquinas, probar) pasa por
 * acá, y acá se renueva el token si está por vencer. Así "se renueva solo"
 * (M2-RF2) no depende de que corra el barrido: si la conexión se usa, se
 * renueva al usarla.
 *
 * LA CARRERA QUE HAY QUE AGUANTAR: Mercado Pago entrega un refresh token nuevo
 * en cada renovación y el viejo deja de servir. Si dos cajas renuevan a la vez,
 * la que llega segunda recibe "token ya usado" aunque la conexión esté sana.
 * Por eso un rechazo NO marca vencida de inmediato: primero se relee, y si otro
 * ya la renovó (el refresh token guardado ya no es el que se usó), se usa la
 * renovada.
 */
export class CredencialVigente {
  private readonly logger = new Logger(CredencialVigente.name);

  constructor(
    private readonly conexiones: ConexionPosRepository,
    private readonly autorizaciones: CatalogoDeAutorizaciones,
    private readonly margenMs: number = MARGEN_DE_RENOVACION_MS,
  ) {}

  /**
   * La conexión, renovada si hacía falta. Lanza `ConexionNoDisponibleException`
   * si no sirve para hablarle al proveedor.
   */
  async de(conexionId: UniqueEntityId, ahora: Date): Promise<ConexionPos> {
    const conexion = await this.conexiones.buscarPorId(conexionId);
    if (conexion === null) {
      throw new ConexionPosNoEncontradaException();
    }
    const vigente = conexion.necesitaRenovar(ahora, this.margenMs)
      ? (await this.renovar(conexion, ahora)).conexion
      : conexion;
    vigente.exigirConectada(ahora);
    return vigente;
  }

  /**
   * Renueva y guarda. Devuelve con qué conexión seguir y qué pasó: la renovada,
   * la que renovó otro, la misma si el proveedor no contestó (su token todavía
   * puede servir), o la que quedó vencida porque el permiso ya no vale.
   */
  async renovar(conexion: ConexionPos, ahora: Date): Promise<Renovacion> {
    const credencial = conexion.credencial;
    if (credencial.tipo !== 'oauth' || credencial.refreshToken === null) {
      return { conexion, resultado: 'sin_renovacion' };
    }
    const refreshTokenUsado = credencial.refreshToken;
    const oauth = this.autorizaciones.para(conexion.proveedor);

    try {
      const tokens = await oauth.renovar(refreshTokenUsado, ahora);
      conexion.renovar(tokens, ahora);
      await this.conexiones.guardar(conexion);
      return { conexion, resultado: 'renovada' };
    } catch (error) {
      if (error instanceof ConexionModificadaEnParaleloException) {
        return { conexion: await this.releer(conexion), resultado: 'renovada_por_otro' };
      }
      if (error instanceof CredencialRechazadaException && error.definitiva) {
        const actual = await this.releer(conexion);
        if (refreshTokenDe(actual) !== refreshTokenUsado) {
          // Otra caja la renovó primero: el refresh token que usamos ya estaba
          // gastado, pero la conexión está sana.
          return { conexion: actual, resultado: 'renovada_por_otro' };
        }
        actual.marcarVencida('Mercado Pago no aceptó renovar el permiso.', ahora);
        await this.guardarSinPisar(actual);
        return { conexion: actual, resultado: 'vencida' };
      }
      // Proveedor caído o respuesta rara: si el token todavía sirve, se sigue
      // con él, y el próximo uso (o el barrido) lo vuelve a intentar.
      this.logger.warn(`No se pudo renovar la conexión ${conexion.id.toString()}: ${(error as Error).message}`);
      return { conexion, resultado: 'sin_respuesta' };
    }
  }

  /**
   * El proveedor rechazó la credencial en plena operación (401): la conexión
   * queda con error para que la pantalla le pida al dueño reconectar.
   */
  async registrarRechazo(conexion: ConexionPos, error: CredencialRechazadaException, ahora: Date): Promise<void> {
    if (conexion.estaDesconectada()) {
      return;
    }
    conexion.marcarConError(error.message, ahora);
    await this.guardarSinPisar(conexion);
  }

  private async releer(conexion: ConexionPos): Promise<ConexionPos> {
    const actual = await this.conexiones.buscarPorId(conexion.id);
    if (actual === null) {
      throw new ConexionPosNoEncontradaException();
    }
    return actual;
  }

  /** Si otro la cambió entretanto (la desconectó, la renovó), gana lo del otro. */
  private async guardarSinPisar(conexion: ConexionPos): Promise<void> {
    try {
      await this.conexiones.guardar(conexion);
    } catch (error) {
      if (!(error instanceof ConexionModificadaEnParaleloException)) {
        throw error;
      }
    }
  }
}
