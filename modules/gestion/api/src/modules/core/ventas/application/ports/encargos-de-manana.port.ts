import { EncargoDeManana } from '../../domain/events/encargos-de-manana.event';

/** Los encargos abiertos que se retiran un día, agrupados por negocio y local. */
export interface EncargosDeUnLocal {
  tenantId: string;
  sucursalId: string;
  local: string;
  encargos: EncargoDeManana[];
}

/**
 * Cross-tenant a propósito: lo lee el cron antes de abrir el alcance de cada
 * negocio (la misma forma que los turnos sin cerrar de la caja).
 */
export abstract class EncargosDeMananaPort {
  abstract delDia(dia: string): Promise<EncargosDeUnLocal[]>;
}
