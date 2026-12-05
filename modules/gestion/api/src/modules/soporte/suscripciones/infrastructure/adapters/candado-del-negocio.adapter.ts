import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, QueryRunner } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CandadoDelNegocioPort } from '../../application/ports/candado-del-negocio.port';
import { PagoDelPlanOcupadoException } from '../../suscripciones.exceptions';
import { FilaLlenaError, TurnosEnMemoria } from './turnos-en-memoria';

/**
 * CUÁNTOS CANDADOS PUEDEN TENER UNA CONEXIÓN TOMADA A LA VEZ, en este proceso.
 *
 * Cada candado ocupa una conexión mientras dura su trabajo, y el trabajo pide
 * otra para sus consultas. Con este tope los candados nunca pasan de tres
 * conexiones tomadas y, con sus consultas, de seis: el resto del pool (diez por
 * defecto) queda para vender. Tiene que ser siempre MENOR que el pool, o vuelve
 * lo del 12-11-2026 (ver abajo).
 */
export const CANDADOS_A_LA_VEZ = 3;

/** Cuántos pedidos del mismo negocio pueden esperar detrás del que está corriendo. */
export const ESPERANDO_POR_NEGOCIO = 8;

/**
 * Cuánto se espera el candado de Postgres cuando lo tiene OTRO servidor. Adentro
 * hay llamados a la pasarela de hasta 15 segundos cada uno, así que un minuto
 * cubre el trabajo más largo y no deja a nadie esperando para siempre.
 */
const ESPERA_DEL_CANDADO_MS = 60_000;

/** El código con que Postgres avisa que se cansó de esperar un candado. */
const CANDADO_NO_DISPONIBLE = '55P03';

/**
 * Cumple `CandadoDelNegocioPort` en dos pasos: una fila en memoria y, ya con el
 * turno, un candado de Postgres.
 *
 * EL CANDADO DE POSTGRES es lo único que comparten las réplicas. Es
 * `pg_advisory_lock`, que ESPERA, a diferencia del `pg_try_advisory_lock` de
 * los crons: acá el segundo no se tiene que saltar el trabajo, tiene que
 * hacerlo después del primero y encontrar lo que ese dejó (la vuelta repetida
 * que ve la suscripción ya creada). Es de sesión y no de transacción porque
 * adentro hay llamados a la pasarela, que no son de base. Por eso toma su
 * propia conexión y la suelta con `finally`. La llave va en dos enteros, el
 * primero propio de este módulo: ese espacio de llaves no se cruza con el de un
 * solo entero que usan los demás candados.
 *
 * LA FILA EN MEMORIA va primero desde el 12-11-2026. Antes la fila se hacía
 * dentro de Postgres: cada pedido tomaba una conexión para esperar su turno, y
 * el trabajo de adentro pedía otra. El pool entrega diez y no tenía tiempo
 * máximo de espera. Con diez pedidos a la vez, de cualquier negocio, cada uno
 * se quedaba con una conexión esperando la segunda, que no existía: nadie
 * soltaba nada y la API entera dejaba de contestar hasta que alguien la
 * reiniciara. Bastaba una cuenta recién registrada apretando doce veces "pagar
 * con tarjeta", o diez avisos de la pasarela en el mismo minuto.
 *
 * Ahora el que espera no tiene nada tomado (`TurnosEnMemoria`), a lo más
 * `CANDADOS_A_LA_VEZ` tienen conexión, y la espera del candado de Postgres
 * tiene tope. La otra mitad del arreglo está en `database.config.ts`: pedir una
 * conexión al pool ya no espera para siempre.
 */
@Injectable()
export class CandadoDelNegocioAdapter extends CandadoDelNegocioPort {
  /** Aparte para que un test pueda acortarla sin esperar un minuto. */
  protected readonly esperaDelCandadoMs: number = ESPERA_DEL_CANDADO_MS;

  private readonly turnos = new TurnosEnMemoria(CANDADOS_A_LA_VEZ, ESPERANDO_POR_NEGOCIO);

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  async conCandado<T>(negocioId: string, trabajo: () => Promise<T>): Promise<T> {
    try {
      return await this.turnos.conTurno(negocioId, () => this.conCandadoDePostgres(negocioId, trabajo));
    } catch (error) {
      if (error instanceof FilaLlenaError) throw new PagoDelPlanOcupadoException();
      throw error;
    }
  }

  private async conCandadoDePostgres<T>(negocioId: string, trabajo: () => Promise<T>): Promise<T> {
    const conexion = this.dataSource.createQueryRunner();
    await conexion.connect();
    try {
      await this.tomarElCandado(conexion, negocioId);
      try {
        return await TenantContext.run(negocioId, trabajo);
      } finally {
        await conexion.query(`SELECT pg_advisory_unlock(hashtext('suscripciones'), hashtext($1))`, [negocioId]);
      }
    } finally {
      await conexion.release();
    }
  }

  /**
   * Toma el candado esperando a lo más `esperaDelCandadoMs`.
   *
   * El tope va con `SET LOCAL` dentro de una transacción, y no con `SET` a
   * secas, para que no quede pegado en una conexión que vuelve al pool. El
   * candado es de sesión: sobrevive al `COMMIT`, que es lo que se quiere.
   */
  private async tomarElCandado(conexion: QueryRunner, negocioId: string): Promise<void> {
    await conexion.startTransaction();
    try {
      await conexion.query(`SET LOCAL lock_timeout = ${Math.trunc(this.esperaDelCandadoMs)}`);
      await conexion.query(`SELECT pg_advisory_lock(hashtext('suscripciones'), hashtext($1))`, [negocioId]);
      await conexion.commitTransaction();
    } catch (error) {
      await conexion.rollbackTransaction();
      if (esCandadoNoDisponible(error)) throw new PagoDelPlanOcupadoException();
      throw error;
    }
  }
}

function esCandadoNoDisponible(error: unknown): boolean {
  const conCodigo = error as { code?: unknown; driverError?: { code?: unknown } } | null;
  return conCodigo?.code === CANDADO_NO_DISPONIBLE || conCodigo?.driverError?.code === CANDADO_NO_DISPONIBLE;
}
