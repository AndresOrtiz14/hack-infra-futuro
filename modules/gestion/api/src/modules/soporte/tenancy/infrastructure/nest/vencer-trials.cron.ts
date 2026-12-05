import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { VencerTrialsUseCase } from '../../application/tenant/vencer-trials.use-case';
import { AvisarVencimientoDelPlanUseCase } from '../../application/plan/avisar-vencimiento-del-plan.use-case';
import { LockDeCron } from '@shared/infrastructure/nest/lock-de-cron';
import { resumenDelError } from '@shared/infrastructure/resumen-del-error';

@Injectable()
export class VencerTrialsCron {
  private readonly logger = new Logger(VencerTrialsCron.name);
  /**
   * Anti-solape, como todos los demás crons (`tenancy-crons.service.ts:36`,
   * `fiscal-crons.service.ts`, `outbox-scheduler.service.ts`): una corrida
   * lenta no se pisa con la siguiente dentro del mismo proceso. Este era el
   * único cron del sistema sin la bandera.
   */
  private corriendo = false;

  constructor(
    private readonly useCase: VencerTrialsUseCase,
    private readonly lock: LockDeCron,
    private readonly avisar: AvisarVencimientoDelPlanUseCase,
  ) {}

  /**
   * Se apaga con `TENANCY_VENCER_TRIALS_ENABLED=false`, igual que los demás.
   *
   * Era el único cron sin interruptor: corría a medianoche pasara lo que
   * pasara, también durante la suite de pruebas. Un cron que escribe y no se
   * puede apagar es la clase de cosa que deja un rojo que no se reproduce.
   */
  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async handleCron() {
    // Antes de pedir el lock: si el job está apagado no hay para qué ir a
    // buscar una conexión y tomar un lock que no se va a usar.
    if (process.env.TENANCY_VENCER_TRIALS_ENABLED === 'false') return;

    // El lock de abajo es entre RÉPLICAS; esta bandera es entre ticks del
    // mismo proceso, para que un cron lento no se pise a sí mismo. Hacen
    // falta las dos, igual que en el poller del buzón.
    if (this.corriendo) return;
    this.corriendo = true;
    this.logger.log('Iniciando cron VencerTrialsUseCase...');
    try {
      await this.lock.ejecutarSolo('tenancy-vencer-trials', async () => {
        const output = await this.useCase.execute();
        this.logger.log(`Trials vencidos: ${output.vencidos}`);
        // Después de vencer: al que ya quedó en modo consulta no se le avisa
        // "vence hoy" (O2-RF8).
        const { avisados } = await this.avisar.execute();
        this.logger.log(`Avisos de vencimiento: ${avisados}`);
      });
    } catch (error) {
      this.logger.error('Error al ejecutar cron VencerTrialsUseCase', resumenDelError(error));
    } finally {
      this.corriendo = false;
    }
  }
}
