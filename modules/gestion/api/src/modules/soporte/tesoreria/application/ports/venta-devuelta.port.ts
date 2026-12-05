import { CodigoMedioPago } from '../../domain/value-objects/medio-pago.vo';

/** Un cobro pagado de la venta: a qué cuenta entró, con qué medio y cuánto le imputó. */
export interface CobroDeLaVenta {
  cuentaId: string;
  medio: CodigoMedioPago;
  /** Lo que ese cobro le imputó a ESTA venta (un cobro puede cubrir varias). */
  monto: number;
}

/**
 * Plata que ya salió de vuelta por la venta: una nota de crédito anterior o la
 * anulación. `referenciaId` es la del movimiento de caja (`nota-credito:{id}`,
 * `anulacion-venta:{id}`); `medio`, con el que se anotó la salida.
 */
export interface DevolucionDeLaVenta {
  referenciaId: string;
  medio: CodigoMedioPago | null;
  monto: number;
}

/**
 * LO QUE TESORERÍA NECESITA SABER DE UNA VENTA QUE SE DEVUELVE: en qué local
 * se hizo, por dónde entró su plata y cuánta ya se devolvió.
 *
 * Sin esto la devolución adivinaba: sacaba la plata de la primera caja activa
 * que viera, aunque la venta se hubiera pagado con tarjeta y la plata nunca
 * hubiera pasado por el cajón (A8 del PRD del cobro integrado). Y sacaba
 * efectivo de una venta fiada o nunca cobrada (P8, auditoría del 12-11).
 *
 * Se lee de las tablas y no del módulo de ventas: ventas importa tesorería, así
 * que importarlo de vuelta arma el ciclo (el mismo motivo del arqueo).
 */
export abstract class VentaDevueltaPort {
  /** El local donde se hizo la venta, o `null` si la venta no está en este negocio. */
  abstract localDe(ventaId: string): Promise<string | null>;

  /** Los cobros pagados de la venta, del más viejo al más nuevo. */
  abstract cobrosDe(ventaId: string): Promise<CobroDeLaVenta[]>;

  /** La plata que ya salió de vuelta por la venta, por notas de crédito o por anularla. */
  abstract devolucionesDe(ventaId: string): Promise<DevolucionDeLaVenta[]>;

  /**
   * Los ids de las notas de crédito de la venta, en cualquier estado. Con ellos
   * se encuentra lo que cada nota dejó en la cuenta corriente del cliente.
   */
  abstract notasDe(ventaId: string): Promise<string[]>;
}
