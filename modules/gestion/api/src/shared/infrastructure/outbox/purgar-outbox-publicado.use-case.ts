import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

/**
 * Cuántos días se guarda un evento ya publicado antes de borrarlo.
 *
 * Noventa días cubre con holgura el motivo por el que se guardan: mirar hacia
 * atrás cuando algo no cuadra ("esta venta del mes pasado, ¿despachó su
 * evento?"). Más allá de eso nadie los consulta nunca, y cada fila sigue
 * pesando en la tabla que el poller lee cada treinta segundos.
 */
export const RETENCION_DIAS_POR_DEFECTO = 90;

/**
 * Cuántas filas borra cada pasada. El borrado toma un lock por fila, así que
 * un DELETE de un millón de filas bloquearía la tabla justo donde el poller
 * necesita entrar. En tandas chicas cada transacción dura milisegundos y el
 * poller nunca espera.
 */
export const TANDA_POR_DEFECTO = 5_000;

/**
 * Cuántas tandas como máximo por corrida. Es un presupuesto de tiempo, el
 * mismo criterio que usa el poller: si quedó más por borrar, lo toma la
 * corrida de mañana. Prefiero que el aseo tarde una semana en ponerse al día
 * antes que una corrida que se coma la noche entera.
 */
export const TANDAS_MAX_POR_DEFECTO = 20;

export interface ResultadoDePurga {
  borrados: number;
  quedaronPendientes: boolean;
}

/**
 * EL ASEO DEL BUZÓN.
 *
 * El buzón guarda cada evento de dominio que pasó por el sistema, y hasta
 * ahora no borraba ninguno: al 27-08, con UN comerciante y diecinueve días de
 * uso, ya tenía diez veces más filas que la tabla de ventas. Esa es la tabla
 * que el poller consulta cada treinta segundos, o sea que el costo de no
 * limpiarla lo paga la operación entera, para siempre y en aumento.
 *
 * Solo borra lo PUBLICADO. Lo pendiente y lo fracasado se quedan por
 * definición: `published_at IS NULL` en los dos casos, así que la condición
 * los excluye sola, sin una regla aparte que alguien pueda romper después.
 * Un evento fracasado es la evidencia de un problema sin resolver; borrarlo
 * sería tapar justamente lo que hay que mirar.
 *
 * Idempotente y re-ejecutable como todo cron del repo: si la corrida anterior
 * murió a mitad de camino, la siguiente vuelve a preguntar por lo mismo y
 * sigue donde iba. No hay estado intermedio que se corrompa.
 */
@Injectable()
export class PurgarOutboxPublicadoUseCase {
  private readonly logger = new Logger(PurgarOutboxPublicadoUseCase.name);

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async execute(ahora: Date = new Date()): Promise<ResultadoDePurga> {
    const dias = Number(process.env.OUTBOX_RETENCION_DIAS ?? RETENCION_DIAS_POR_DEFECTO);
    const tanda = Number(process.env.OUTBOX_PURGA_TANDA ?? TANDA_POR_DEFECTO);
    const tandasMax = Number(process.env.OUTBOX_PURGA_TANDAS_MAX ?? TANDAS_MAX_POR_DEFECTO);

    // Una retención de cero o negativa borraría el buzón entero, incluida la
    // ventana que sirve para diagnosticar lo de hoy. Un typo en una variable
    // de entorno no puede tener ese poder: se ignora y se avisa.
    if (!Number.isFinite(dias) || dias < 1) {
      this.logger.error(
        `OUTBOX_RETENCION_DIAS=${process.env.OUTBOX_RETENCION_DIAS} no es un número de días válido; no se purga nada.`,
      );
      return { borrados: 0, quedaronPendientes: false };
    }

    const corte = new Date(ahora.getTime() - dias * 24 * 60 * 60 * 1000);
    let borrados = 0;

    for (let i = 0; i < tandasMax; i++) {
      // El subselect con LIMIT es lo que acota la tanda: `DELETE ... LIMIT` no
      // existe en Postgres. Ordenar por `published_at` hace que se vaya lo más
      // viejo primero, así una corrida interrumpida igual deja el buzón mejor
      // que como lo encontró.
      const resultado = await this.dataSource.query(
        `DELETE FROM outbox_events
          WHERE id IN (
            SELECT id FROM outbox_events
             WHERE published_at IS NOT NULL AND published_at < $1
             ORDER BY published_at
             LIMIT $2
          )`,
        [corte, tanda],
      );
      const enEstaTanda = Array.isArray(resultado) ? (resultado[1] as number) : 0;
      borrados += enEstaTanda;
      if (enEstaTanda < tanda) {
        return { borrados, quedaronPendientes: false };
      }
    }

    // Se acabó el presupuesto de tandas con trabajo todavía por delante. No es
    // un error: es el aseo poniéndose al día de a poco, y decirlo en el log
    // permite notar si nunca alcanza (ahí el problema es la retención, no la
    // tanda).
    return { borrados, quedaronPendientes: true };
  }
}
