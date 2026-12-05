import { Suscripcion } from '../domain/entities/suscripcion.entity';
import { CodigoEstadoSuscripcion } from '../domain/value-objects/estado-suscripcion.vo';
import { Periodicidad, Tarjeta } from '../domain/value-objects/plan-contratado';

/** La suscripción como la ve la pestaña Plan, dentro de `GET /tenants/mi-plan` (O2-RF6). */
export interface VistaDeSuscripcion {
  estado: CodigoEstadoSuscripcion;
  periodicidad: Periodicidad;
  tarjeta: Tarjeta | null;
  /** ISO. `null` si no hay próximo cobro (pendiente o cancelada). */
  proximoCobro: string | null;
  /** ISO. Hasta cuándo fue (o va) el mes gratis del anual; `null` si nunca lo usó. */
  mesGratisHasta: string | null;
}

export function vistaDeSuscripcion(suscripcion: Suscripcion): VistaDeSuscripcion {
  return {
    estado: suscripcion.estado.codigo,
    periodicidad: suscripcion.periodicidad,
    tarjeta: suscripcion.tarjeta === null ? null : { ...suscripcion.tarjeta },
    proximoCobro: suscripcion.proximoCobro?.toISOString() ?? null,
    mesGratisHasta: suscripcion.mesGratisHasta?.toISOString() ?? null,
  };
}
