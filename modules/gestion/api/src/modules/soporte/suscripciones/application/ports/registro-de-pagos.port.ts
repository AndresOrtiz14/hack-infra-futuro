import { Periodicidad, PlanContratado, ProveedorDeCobro } from '../../domain/value-objects/plan-contratado';

export interface PagoConTarjeta {
  negocioId: string;
  proveedor: ProveedorDeCobro;
  /** Única por proveedor: el mismo cobro avisado dos veces se registra una (O3-RN1). */
  referencia: string;
  plan: PlanContratado;
  /** Si es el cobro de un mes o de un año: queda en la nota del pago. */
  periodicidad: Periodicidad;
  monto: number;
  periodoDesde: Date;
  /** Exclusivo: el instante en que empieza el período siguiente. */
  periodoHasta: Date;
}

/** Un cargo de adicionales. Sale en Mis pagos y no paga el plan. */
export interface CargoDeAdicionales {
  negocioId: string;
  proveedor: ProveedorDeCobro;
  /** Única por proveedor: reintentar no lo anota dos veces. */
  referencia: string;
  plan: PlanContratado;
  monto: number;
  periodoDesde: Date;
  periodoHasta: Date;
  nota: string;
  pagadoEl: Date;
}

export type ResultadoDelRegistro = 'registrado' | 'ya_estaba';

/**
 * REGISTRAR UN PAGO Y CORRER EL `pagadoHasta`, visto desde el cobro.
 *
 * La tabla de pagos y la regla de cómo un pago mueve las fechas del plan son de
 * `tenancy` (O2 y O4 también registran pagos, a mano). Este módulo solo sabe
 * que un cobro quedó pagado y lo entrega: el cruce va por un adaptador de
 * infraestructura, como manda la regla de capas.
 *
 * Quien lo implementa: registra el pago, corre `pagadoHasta` al fin del período
 * pagado, deja el negocio `activo` en ese plan (también si estaba en solo
 * lectura, O3-RN4) y contesta `ya_estaba` si la referencia ya existía.
 */
export abstract class RegistroDePagosPort {
  abstract registrarPagoConTarjeta(pago: PagoConTarjeta): Promise<ResultadoDelRegistro>;

  /** Lo anota para Mis pagos. NO corre el `pagadoHasta` ni cambia el plan o el estado del negocio. */
  abstract registrarCargoDeAdicionales(cargo: CargoDeAdicionales): Promise<ResultadoDelRegistro>;
}
