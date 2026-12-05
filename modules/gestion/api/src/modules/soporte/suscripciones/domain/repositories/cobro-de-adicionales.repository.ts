import { CobroDeAdicionales } from '../entities/cobro-de-adicionales.entity';

/** Los cobros mensuales de adicionales del negocio activo: uno por período. */
export abstract class CobroDeAdicionalesRepository {
  abstract buscarDelPeriodo(periodoDesde: string): Promise<CobroDeAdicionales | null>;
  /** El que quedó sin resolver, si hay: el primer mes del mensual lo reintenta el cron. */
  abstract buscarPendiente(): Promise<CobroDeAdicionales | null>;
  abstract guardar(cobro: CobroDeAdicionales): Promise<void>;
}
