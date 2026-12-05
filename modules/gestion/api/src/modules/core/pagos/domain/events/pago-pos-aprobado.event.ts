import { DomainEvent } from '@shared/domain/domain-event';
import { TarjetaDelCobro } from '../value-objects/tarjeta-del-cobro';

/**
 * Lo que cuentan los dos eventos finales del cobro con máquina.
 *
 * Es contrato con los que escuchan (la venta que se completa sola, la caja):
 * se agregan campos, no se renombran.
 */
export interface DatosDelPagoPos {
  intentoId: string;
  /** La venta que se cobraba. `null` en el cobro de prueba de una máquina. */
  ventaId: string | null;
  terminalId: string;
  /** El local del cobro. `null` solo en los intentos anteriores a que se guardara. */
  sucursalId: string | null;
  /** Quién lo mandó a la máquina. */
  usuarioId: string | null;
  /** En pesos, entero. */
  monto: number;
  tarjeta?: TarjetaDelCobro;
  autorizacion?: string;
  referenciaProveedor?: string;
}

/**
 * La máquina aprobó el cobro. Quien quiera enterarse (la venta que se completa
 * sola, la caja) escucha este evento; el módulo de pagos no llama a nadie.
 *
 * Puede llegar más de una vez (camino rápido y buzón): quien escucha tiene que
 * ser idempotente por `intentoId`.
 */
export class PagoPosAprobadoEvent implements DomainEvent {
  readonly eventName = 'pago-pos.aprobado';
  readonly aggregateId: string;
  readonly intentoId: string;
  readonly ventaId: string | null;
  readonly terminalId: string;
  readonly sucursalId: string | null;
  readonly usuarioId: string | null;
  readonly monto: number;
  readonly tarjeta?: TarjetaDelCobro;
  readonly autorizacion?: string;
  readonly referenciaProveedor?: string;
  readonly occurredOn: Date;

  constructor(datos: DatosDelPagoPos, occurredOn: Date) {
    this.aggregateId = datos.intentoId;
    this.intentoId = datos.intentoId;
    this.ventaId = datos.ventaId;
    this.terminalId = datos.terminalId;
    this.sucursalId = datos.sucursalId;
    this.usuarioId = datos.usuarioId;
    this.monto = datos.monto;
    if (datos.tarjeta !== undefined) this.tarjeta = datos.tarjeta;
    if (datos.autorizacion !== undefined) this.autorizacion = datos.autorizacion;
    if (datos.referenciaProveedor !== undefined) this.referenciaProveedor = datos.referenciaProveedor;
    this.occurredOn = occurredOn;
  }
}
