import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { LockDeCron } from '@shared/infrastructure/nest/lock-de-cron';
import { CobrarAdicionalesDeAnualesUseCase } from '../../application/cobrar-adicionales-de-anuales.use-case';

/** Todos los días a las 06:30 UTC, después de la sincronización con la pasarela. */
const CRON_POR_DEFECTO = '30 6 * * *';

/**
 * EL COBRO DIARIO DE LOS ADICIONALES DE LOS PLANES ANUALES: revisa quién ya
 * llegó a su cobro mensual y reintenta los rechazados. Se apaga con
 * `SUSCRIPCIONES_SINCRONIZAR_ENABLED=false` y el horario se cambia con
 * `SUSCRIPCIONES_ADICIONALES_CRON`.
 */
@Injectable()
export class CobrarAdicionalesCron {
  private readonly logger = new Logger(CobrarAdicionalesCron.name);
  private corriendo = false;

  constructor(
    private readonly cobrar: CobrarAdicionalesDeAnualesUseCase,
    private readonly lock: LockDeCron,
  ) {}

  @Cron(process.env.SUSCRIPCIONES_ADICIONALES_CRON ?? CRON_POR_DEFECTO, { name: 'suscripciones-adicionales' })
  async manejarCron(): Promise<void> {
    if (process.env.SUSCRIPCIONES_SINCRONIZAR_ENABLED === 'false' || this.corriendo) return;
    this.corriendo = true;
    try {
      await this.lock.ejecutarSolo('suscripciones-adicionales', async () => {
        const salida = await this.cobrar.execute();
        this.logger.log(
          `Adicionales de anuales: intentados ${salida.intentados}, cobrados ${salida.cobrados}, rechazados ${salida.rechazados}, con error ${salida.conError}`,
        );
      });
    } catch (error) {
      this.logger.error(
        'El cobro de adicionales de los anuales falló de forma inesperada',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.corriendo = false;
    }
  }
}
