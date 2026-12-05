import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { LockDeCron } from '@shared/infrastructure/nest/lock-de-cron';
import { RenovarConexionesPorVencerUseCase } from '../../application/conexiones/renovar-conexiones-por-vencer.use-case';

/** Una vez al día, de madrugada: el token dura 180 días y se renueva con 30 de margen. */
const CRON_POR_DEFECTO = '0 4 * * *';

/**
 * El barrido que renueva los tokens de Mercado Pago antes de que venzan
 * (M2-RF2, "se renueva solo"). Con el mismo candado entre instancias que los
 * otros crons: dos réplicas renovando a la vez gastarían el refresh token dos
 * veces.
 */
@Injectable()
export class RenovarConexionesCron {
  private readonly logger = new Logger(RenovarConexionesCron.name);
  private corriendo = false;

  constructor(
    private readonly renovar: RenovarConexionesPorVencerUseCase,
    private readonly lock: LockDeCron,
  ) {}

  @Cron(process.env.PAGOS_POS_RENOVAR_CRON ?? CRON_POR_DEFECTO, { name: 'pagos-pos-renovar-conexiones' })
  async manejar(): Promise<void> {
    if (process.env.PAGOS_POS_RENOVAR_ENABLED === 'false' || this.corriendo) {
      return;
    }
    this.corriendo = true;
    try {
      await this.lock.ejecutarSolo('pagos-pos-renovar-conexiones', async () => {
        const { renovadas, vencidas, fallidas } = await this.renovar.execute();
        if (renovadas + vencidas + fallidas > 0) {
          this.logger.log(`Conexiones por vencer: ${renovadas} renovadas, ${vencidas} vencidas, ${fallidas} sin respuesta`);
        }
      });
    } catch (error) {
      this.logger.error('La renovación de conexiones falló', error instanceof Error ? error.stack : error);
    } finally {
      this.corriendo = false;
    }
  }
}
