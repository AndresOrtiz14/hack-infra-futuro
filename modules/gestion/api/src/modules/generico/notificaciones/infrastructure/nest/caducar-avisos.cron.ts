import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { LockDeCron } from '@shared/infrastructure/nest/lock-de-cron';
import { NotificacionRepository } from '../../domain/repositories/notificacion.repository';

/** Todos los días a las 4:10, cuando nadie está vendiendo. */
const CRON_POR_DEFECTO = '10 4 * * *';
/** Lo que ya leyeron todos se guarda un mes, por si alguien lo quiere volver a buscar. */
export const DIAS_QUE_SE_GUARDA_LO_LEIDO = 30;

/**
 * EL ASEO DE LA CAMPANA (19-10-2026): los avisos que ya leyeron todos los que
 * los ven se borran a los 30 días de la última lectura. Mientras alguien no lo
 * haya leído se queda, por viejo que sea: puede ser lo único que le dice al
 * dueño que algo sigue pendiente, aunque el cajero ya lo haya visto. Un fallo acá no apura a nadie;
 * mañana vuelve a correr.
 */
@Injectable()
export class CaducarAvisosCron {
  private readonly logger = new Logger(CaducarAvisosCron.name);

  constructor(
    private readonly notificaciones: NotificacionRepository,
    private readonly lock: LockDeCron,
  ) {}

  @Cron(process.env.NOTIFICACIONES_CADUCAR_CRON ?? CRON_POR_DEFECTO, { name: 'notificaciones-caducar' })
  async manejar(ahora: Date = new Date()): Promise<void> {
    if (process.env.NOTIFICACIONES_CADUCAR_ENABLED === 'false') return;
    try {
      await this.lock.ejecutarSolo('notificaciones-caducar', async () => {
        const limite = new Date(ahora.getTime() - DIAS_QUE_SE_GUARDA_LO_LEIDO * 24 * 3600_000);
        const borradas = await this.notificaciones.caducarLeidasAntesDe(limite);
        if (borradas > 0) this.logger.log(`Campana: se borraron ${borradas} aviso(s) que todos leyeron hace más de un mes.`);
      });
    } catch (error) {
      this.logger.error('El aseo de la campana falló; se reintenta mañana', error instanceof Error ? error.stack : error);
    }
  }
}
