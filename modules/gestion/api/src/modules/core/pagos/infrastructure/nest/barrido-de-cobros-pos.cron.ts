import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { LockDeCron } from '@shared/infrastructure/nest/lock-de-cron';
import { BarrerCobrosPosUseCase } from '../../application/cobros/barrer-cobros-pos.use-case';

/** Cada minuto (M0-RF6). */
const CRON_POR_DEFECTO = '* * * * *';

/** Cuántos errores de una vuelta se escriben en el log: el resto es el mismo problema repetido. */
const ERRORES_EN_EL_LOG = 10;

/**
 * El barrido de los cobros con máquina. Vive en el backend y no en la pantalla
 * a propósito: el cobro tiene que terminar aunque el navegador se haya cerrado.
 *
 * Con su lock de Postgres (una sola réplica lo corre) y su guard anti-solape
 * del mismo proceso. Se apaga con `PAGOS_POS_BARRIDO_ENABLED=false`.
 */
@Injectable()
export class BarridoDeCobrosPosCron {
  private readonly logger = new Logger(BarridoDeCobrosPosCron.name);
  private corriendo = false;

  constructor(
    private readonly barrer: BarrerCobrosPosUseCase,
    private readonly lock: LockDeCron,
  ) {}

  @Cron(process.env.PAGOS_POS_BARRIDO_CRON ?? CRON_POR_DEFECTO, { name: 'pagos-pos-barrido' })
  async manejar(): Promise<void> {
    if (process.env.PAGOS_POS_BARRIDO_ENABLED === 'false' || this.corriendo) {
      return;
    }
    this.corriendo = true;
    try {
      await this.lock.ejecutarSolo('pagos-pos-barrido', async () => {
        const resumen = await this.barrer.execute();
        if (resumen.sinVenta > 0) {
          this.logger.warn(`Barrido de cobros: ${resumen.sinVenta} cobro(s) aprobado(s) quedaron sin venta`);
        }
        for (const error of resumen.errores.slice(0, ERRORES_EN_EL_LOG)) {
          this.logger.error(`Barrido de cobros: ${error}`);
        }
      });
    } catch (error) {
      this.logger.error('El barrido de cobros con máquina falló', error instanceof Error ? error.stack : error);
    } finally {
      this.corriendo = false;
    }
  }
}
