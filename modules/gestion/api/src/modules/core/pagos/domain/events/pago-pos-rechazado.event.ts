import { DomainEvent } from '@shared/domain/domain-event';
import { TarjetaDelCobro } from '../value-objects/tarjeta-del-cobro';
import { DatosDelPagoPos } from './pago-pos-aprobado.event';

/**
 * La máquina (o su proveedor) rechazó el cobro: la venta sigue en borrador y
 * la caja reintenta u ofrece otra forma de pago. Misma forma que
 * `pago-pos.aprobado`, más el motivo ya traducido.
 */
export class PagoPosRechazadoEvent implements DomainEvent {
  readonly eventName = 'pago-pos.rechazado';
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
  /** Por qué no se pagó, en palabras para la persona. */
  readonly motivo: string;
  readonly occurredOn: Date;

  constructor(datos: DatosDelPagoPos, motivo: string, occurredOn: Date) {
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
    this.motivo = motivo;
    this.occurredOn = occurredOn;
  }
}
