import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

/**
 * QUE UN JOB CORRA UNA VEZ AUNQUE HAYA VARIAS RÉPLICAS.
 *
 * Los crons son `@Cron` de `@nestjs/schedule` dentro del mismo proceso que
 * sirve la API. Hoy eso funciona porque hay UNA réplica. El día que Railway
 * escale a dos, los dos procesos disparan el mismo job al mismo segundo, y ahí
 * el problema deja de ser teórico: dos procesos armando sobres a la vez pueden
 * mandar el mismo DTE timbrado en dos sobres, con dos `trackId`, al SII.
 *
 * El guard `if (this.corriendo)` que ya tienen varios crons NO cubre esto: es
 * una variable de instancia, o sea que protege contra el solape de dos ticks
 * DEL MISMO proceso. Entre procesos no existe.
 *
 * La respuesta es un lock de Postgres, que es el único lugar que las réplicas
 * comparten. `pg_try_advisory_lock` no espera: si otra réplica lo tiene, esta
 * devuelve `false` al toque y se salta el tick. Es lo que se quiere en un cron
 * —el trabajo lo va a hacer el otro— y lo contrario de lo que se querría en una
 * venta, donde sí hay que esperar el turno (`pg_advisory_xact_lock`, que es el
 * que usan el correlativo de ventas y el folio del CAF).
 *
 * El lock es de SESIÓN y no de transacción porque un job no es una transacción:
 * corre muchas, y algunas ni siquiera son de base. Por eso toma su propia
 * conexión y la suelta al final, con `finally`, incluso si el job lanza.
 *
 * DOS LLAVES Y NO UNA, para no compartir espacio con las ventas. Postgres
 * guarda las llaves de un número y las de dos números en espacios separados.
 * El correlativo de ventas usa la de un número (`hashtext` de su clave); si el
 * cron usara esa misma, un nombre de job y la clave de un negocio podrían dar
 * el mismo número, y cada venta de ese negocio esperaría a que el cron
 * terminara. La primera llave es el dueño, igual que en `CandadoDelNegocio`.
 */
@Injectable()
export class LockDeCron {
  private readonly logger = new Logger(LockDeCron.name);

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * Corre `tarea` solo si esta réplica consigue el lock de `nombre`.
   *
   * Devuelve `true` si la corrió y `false` si otra réplica la estaba
   * corriendo. El `false` no es un error: es el caso normal cuando hay más de
   * una réplica, y por eso se loguea en debug y no en warn.
   */
  async ejecutarSolo(nombre: string, tarea: () => Promise<void>): Promise<boolean> {
    const conexion = this.dataSource.createQueryRunner();
    await conexion.connect();
    try {
      const [{ tomado }] = (await conexion.query(
        `SELECT pg_try_advisory_lock(hashtext('lock-de-cron'), hashtext($1)) AS tomado`,
        [nombre],
      )) as Array<{ tomado: boolean }>;

      if (!tomado) {
        this.logger.debug(`El job "${nombre}" ya lo está corriendo otra réplica; se salta el tick.`);
        return false;
      }

      try {
        await tarea();
      } finally {
        // Sin esto el lock queda tomado hasta que la conexión muera, y como el
        // pool las recicla eso puede ser mucho rato: el job no volvería a
        // correr en ninguna réplica.
        await conexion.query(`SELECT pg_advisory_unlock(hashtext('lock-de-cron'), hashtext($1))`, [nombre]);
      }
      return true;
    } finally {
      await conexion.release();
    }
  }
}
