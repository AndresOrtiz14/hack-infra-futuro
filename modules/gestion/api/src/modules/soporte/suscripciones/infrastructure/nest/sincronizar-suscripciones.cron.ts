import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { LockDeCron } from '@shared/infrastructure/nest/lock-de-cron';
import { SincronizarSuscripcionesUseCase } from '../../application/sincronizar-suscripciones.use-case';

/** Todos los días a las 06:00 UTC (las 2 o las 3 de la mañana en Chile): nadie está pagando. */
const CRON_POR_DEFECTO = '0 6 * * *';

/**
 * LA SINCRONIZACIÓN DIARIA CON LA PASARELA (O3-RF7), por si un aviso de pago
 * no llegó.
 *
 * Se apaga con `SUSCRIPCIONES_SINCRONIZAR_ENABLED=false` (la suite de pruebas
 * lo apaga) y el horario se cambia con `SUSCRIPCIONES_SINCRONIZAR_CRON`. Como
 * los demás crons: una bandera contra el solape dentro del proceso y el candado
 * de Postgres entre réplicas.
 */
@Injectable()
export class SincronizarSuscripcionesCron {
  private readonly logger = new Logger(SincronizarSuscripcionesCron.name);
  private corriendo = false;

  constructor(
    private readonly sincronizar: SincronizarSuscripcionesUseCase,
    private readonly lock: LockDeCron,
  ) {}

  @Cron(process.env.SUSCRIPCIONES_SINCRONIZAR_CRON ?? CRON_POR_DEFECTO, { name: 'suscripciones-sincronizar' })
  async manejarCron(): Promise<void> {
    if (process.env.SUSCRIPCIONES_SINCRONIZAR_ENABLED === 'false' || this.corriendo) return;
    this.corriendo = true;
    try {
      await this.lock.ejecutarSolo('suscripciones-sincronizar', async () => {
        const salida = await this.sincronizar.execute();
        this.logger.log(
          `Suscripciones sincronizadas: ${salida.revisadas}, pagos nuevos: ${salida.pagosRegistrados}, con error: ${salida.conError}`,
        );
      });
    } catch (error) {
      this.logger.error(
        'La sincronización de suscripciones falló de forma inesperada',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.corriendo = false;
    }
  }
}
