import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DetectarTurnosSinCerrarUseCase } from '../../application/cierre-caja/detectar-turnos-sin-cerrar.use-case';
import { LockDeCron } from '@shared/infrastructure/nest/lock-de-cron';

/** Cada 15 minutos: suficiente para avisar dentro de la media hora siguiente al cierre. */
const CRON_POR_DEFECTO = '*/15 * * * *';

/**
 * El cron del recordatorio de cierre (C5-RF2). Vive en el backend y no en la
 * pantalla a propósito: tiene que sonar cuando la pantalla está cerrada, que
 * es justo cuando importa. Guard anti-solape como los crons fiscales.
 */
@Injectable()
export class RecordatorioDeCierreCron {
  private readonly logger = new Logger(RecordatorioDeCierreCron.name);
  private corriendo = false;

  constructor(
    private readonly detectar: DetectarTurnosSinCerrarUseCase,
    private readonly lock: LockDeCron,
  ) {}

  @Cron(process.env.CAJA_RECORDATORIO_CRON ?? CRON_POR_DEFECTO, { name: 'caja-recordatorio-de-cierre' })
  async manejar(): Promise<void> {
    if (process.env.CAJA_RECORDATORIO_ENABLED === 'false' || this.corriendo) {
      return;
    }
    this.corriendo = true;
    try {
      await this.lock.ejecutarSolo('caja-recordatorio-de-cierre', async () => {
        const avisados = await this.detectar.execute();
        if (avisados.length > 0) {
          this.logger.log(`Recordatorio de cierre: ${avisados.length} turno(s) siguen abiertos pasada la hora`);
        }
      });
    } catch (error) {
      this.logger.error('El recordatorio de cierre falló', error instanceof Error ? error.stack : error);
    } finally {
      this.corriendo = false;
    }
  }
}
