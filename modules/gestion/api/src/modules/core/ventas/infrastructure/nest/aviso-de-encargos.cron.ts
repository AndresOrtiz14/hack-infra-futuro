import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { LockDeCron } from '@shared/infrastructure/nest/lock-de-cron';
import { AvisarEncargosDeMananaUseCase } from '../../application/encargo/avisar-encargos-de-manana.use-case';

/** Cada hora, a los cinco minutos: el primero que pase las 08:00 de Chile avisa; los demás no repiten. */
const CRON_POR_DEFECTO = '5 * * * *';

/**
 * El cron del aviso de los encargos de mañana (24-10-2026). En el backend y no
 * en la pantalla: tiene que sonar aunque nadie tenga Encargos abierto. Con
 * guardia anti-solape y el candado entre réplicas, como el recordatorio de
 * cierre de la caja.
 */
@Injectable()
export class AvisoDeEncargosCron {
  private readonly logger = new Logger(AvisoDeEncargosCron.name);
  private corriendo = false;

  constructor(
    private readonly avisar: AvisarEncargosDeMananaUseCase,
    private readonly lock: LockDeCron,
  ) {}

  @Cron(process.env.ENCARGOS_AVISO_CRON ?? CRON_POR_DEFECTO, { name: 'encargos-aviso-de-manana' })
  async manejar(): Promise<void> {
    if (process.env.ENCARGOS_AVISO_ENABLED === 'false' || this.corriendo) return;
    this.corriendo = true;
    try {
      await this.lock.ejecutarSolo('encargos-aviso-de-manana', async () => {
        const locales = await this.avisar.execute();
        if (locales > 0) this.logger.log(`Aviso de encargos de mañana: ${locales} local(es)`);
      });
    } catch (error) {
      this.logger.error('El aviso de encargos de mañana falló', error instanceof Error ? error.stack : error);
    } finally {
      this.corriendo = false;
    }
  }
}
