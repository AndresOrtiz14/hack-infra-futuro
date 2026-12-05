import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { LockDeCron } from '@shared/infrastructure/nest/lock-de-cron';
import { CompletarInscripcionesEnCursoUseCase } from '../../application/completar-inscripciones-en-curso.use-case';

/**
 * Cada 10 minutos. El que inscribió la tarjeta y no volvió cree que ya pagó:
 * esperar hasta la sincronización de la noche es dejarlo un día pendiente.
 */
const CRON_POR_DEFECTO = '*/10 * * * *';

/**
 * LA REVISIÓN DE LAS INSCRIPCIONES DE TARJETA QUE QUEDARON A MEDIAS: la vuelta
 * del navegador no llegó y la suscripción quedó pendiente (ver
 * `CompletarInscripcionesEnCursoUseCase`).
 *
 * Solo mira las que tienen un token anotado de los últimos dos días, así que
 * casi siempre no hay nada que hacer y no llama a la pasarela. Se apaga con la
 * misma variable que la sincronización (`SUSCRIPCIONES_SINCRONIZAR_ENABLED`,
 * que la suite de pruebas apaga) y el horario se cambia con
 * `SUSCRIPCIONES_INSCRIPCIONES_CRON`. Como los demás crons: una bandera contra
 * el solape dentro del proceso y el candado de Postgres entre réplicas.
 */
@Injectable()
export class CompletarInscripcionesCron {
  private readonly logger = new Logger(CompletarInscripcionesCron.name);
  private corriendo = false;

  constructor(
    private readonly completar: CompletarInscripcionesEnCursoUseCase,
    private readonly lock: LockDeCron,
  ) {}

  @Cron(process.env.SUSCRIPCIONES_INSCRIPCIONES_CRON ?? CRON_POR_DEFECTO, { name: 'suscripciones-inscripciones' })
  async manejarCron(): Promise<void> {
    if (process.env.SUSCRIPCIONES_SINCRONIZAR_ENABLED === 'false' || this.corriendo) return;
    this.corriendo = true;
    try {
      await this.lock.ejecutarSolo('suscripciones-inscripciones', async () => {
        const salida = await this.completar.execute();
        if (salida.revisadas > 0 || salida.conError > 0) {
          this.logger.log(
            `Inscripciones de tarjeta revisadas: ${salida.revisadas}, completadas: ${salida.completadas}, con error: ${salida.conError}`,
          );
        }
      });
    } catch (error) {
      this.logger.error(
        'La revisión de inscripciones de tarjeta falló de forma inesperada',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.corriendo = false;
    }
  }
}
