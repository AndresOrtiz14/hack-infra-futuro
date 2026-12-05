import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ProcesarOutboxPendienteUseCase } from './procesar-outbox-pendiente.use-case';
import { PurgarOutboxPublicadoUseCase } from './purgar-outbox-publicado.use-case';
import { LockDeCron } from '../nest/lock-de-cron';

/** Expresión cron por defecto: cada 30 segundos (razonable para desarrollo/demo). */
export const OUTBOX_POLL_CRON_POR_DEFECTO = '*/30 * * * * *';
/**
 * El aseo corre una vez al día, de madrugada. El servidor está en hora de
 * Chile, así que las 4 AM son las 4 AM del comerciante: ningún almacén está
 * vendiendo, y si el aseo se demora no le compite al poller por la tabla.
 */
export const OUTBOX_PURGA_CRON_POR_DEFECTO = '0 0 4 * * *';
/** Cuántas filas pendientes procesa como máximo cada corrida (mismo criterio de "presupuesto de tiempo" que docs/arquitectura.md, sección "Cron / jobs"). */
export const OUTBOX_POLL_LIMITE_POR_DEFECTO = 50;

/**
 * Track P3: dispara `ProcesarOutboxPendienteUseCase` sola, sin invocación manual.
 * Configurable por env (no hardcodeado):
 * - `OUTBOX_POLL_CRON`: expresión cron (default cada 30s — @nestjs/schedule usa
 *   sintaxis de 6 campos, con segundos).
 * - `OUTBOX_POLL_LIMITE`: filas pendientes por corrida (default 50).
 * - `OUTBOX_POLL_ENABLED`: `'false'` desactiva el cron (por si hace falta
 *   correr la app sin el poller, ej. en un test de integración con Nest real).
 *
 * Cada corrida es idempotente y re-ejecutable (docs/arquitectura.md, "Cron / jobs"): si la corrida
 * anterior no terminó de marcar todo, la siguiente simplemente vuelve a leer
 * `publishedAt IS NULL` — no hay estado a medio camino que se corrompa.
 */
@Injectable()
export class OutboxSchedulerService {
  private readonly logger = new Logger(OutboxSchedulerService.name);
  private ejecutando = false;

  constructor(
    private readonly procesarOutbox: ProcesarOutboxPendienteUseCase,
    private readonly purgarOutbox: PurgarOutboxPublicadoUseCase,
    private readonly lock: LockDeCron,
  ) {}

  @Cron(process.env.OUTBOX_POLL_CRON ?? OUTBOX_POLL_CRON_POR_DEFECTO, { name: 'outbox-poller' })
  async manejarCron(): Promise<void> {
    if (process.env.OUTBOX_POLL_ENABLED === 'false') {
      return;
    }
    // Evita solapar corridas si una anterior todavía está procesando (ej. una
    // corrida lenta bajo carga real) — la siguiente espera al próximo tick.
    if (this.ejecutando) {
      this.logger.warn('Corrida anterior del poller todavía en curso; se salta este tick.');
      return;
    }
    this.ejecutando = true;
    try {
      // El lock es entre RÉPLICAS; `this.ejecutando` de arriba es entre ticks
      // del mismo proceso. Hacen falta los dos.
      await this.lock.ejecutarSolo('outbox-poller', async () => {
        const limite = Number(process.env.OUTBOX_POLL_LIMITE ?? OUTBOX_POLL_LIMITE_POR_DEFECTO);
        const resultado = await this.procesarOutbox.execute(limite);
        if (resultado.procesados > 0) {
          this.logger.log(
            `Outbox: procesados=${resultado.procesados} publicados=${resultado.publicados} fallidos=${resultado.fallidos} fracasados=${resultado.fracasados}`,
          );
        }
        // Un fracaso amerita su propia línea de error: el resumen agregado de
        // arriba no distingue una fila trabada de una nueva, y esto es lo que
        // hace que el fracaso se vea en el log de la plataforma además de en la
        // campana y en la bandeja de /outbox/fracasados.
        if (resultado.fracasados > 0) {
          this.logger.error(
            `Outbox: ${resultado.fracasados} evento(s) FRACASARON definitivamente; revisa /outbox/fracasados.`,
          );
        }
      });
    } catch (error) {
      this.logger.error('Corrida del poller del outbox falló de forma inesperada', error instanceof Error ? error.stack : error);
    } finally {
      this.ejecutando = false;
    }
  }

  /**
   * El aseo diario. Va en este servicio y no en uno propio porque comparte
   * dueño con el poller: los dos son el ciclo de vida de la misma tabla.
   *
   * Toma su PROPIO lock (`outbox-purga`, no `outbox-poller`): son tareas
   * distintas y una no debe poder bloquear a la otra. El aseo puede tardar; el
   * poller no puede esperarlo.
   *
   * Un fallo acá no es urgente —el buzón sigue funcionando con filas de más—
   * así que se loguea y se sigue, sin campana ni reintento: mañana vuelve a
   * correr y toma lo que quedó.
   */
  @Cron(process.env.OUTBOX_PURGA_CRON ?? OUTBOX_PURGA_CRON_POR_DEFECTO, { name: 'outbox-purga' })
  async manejarPurga(): Promise<void> {
    if (process.env.OUTBOX_PURGA_ENABLED === 'false') {
      return;
    }
    try {
      await this.lock.ejecutarSolo('outbox-purga', async () => {
        const resultado = await this.purgarOutbox.execute();
        if (resultado.borrados > 0) {
          this.logger.log(
            `Outbox: aseo borró ${resultado.borrados} evento(s) ya publicados` +
              (resultado.quedaronPendientes ? '; quedó más para la próxima corrida.' : '.'),
          );
        }
        // Que SIEMPRE quede trabajo pendiente significa que el aseo no alcanza
        // a seguirle el ritmo a lo que entra. Se arregla subiendo la tanda o
        // bajando la retención, y para eso hay que poder verlo.
        if (resultado.quedaronPendientes) {
          this.logger.warn('Outbox: el aseo agotó su presupuesto de tandas sin terminar.');
        }
      });
    } catch (error) {
      this.logger.error(
        'El aseo del outbox falló; el buzón sigue operativo y se reintenta mañana',
        error instanceof Error ? error.stack : error,
      );
    }
  }
}
