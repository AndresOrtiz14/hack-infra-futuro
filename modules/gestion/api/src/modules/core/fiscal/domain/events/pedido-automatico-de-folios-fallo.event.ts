import { DomainEvent } from '@shared/domain/domain-event';

/**
 * El pedido automático intentó pedir folios y no los consiguió. `detenido` dice
 * si con este fallo el sistema dejó de intentarlo solo: a los tres fallos
 * seguidos, o de inmediato si el SII ya había asignado un rango que no quedó
 * cargado (`rangoAsignado`), porque ahí pedir de nuevo quemaría otro.
 */
export class PedidoAutomaticoDeFoliosFallo implements DomainEvent {
  readonly eventName = 'folios.pedido_automatico_fallo';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly tipoDte: number,
    /** Lo que contestó el SII, o lo que falló de nuestro lado, en texto para el dueño. */
    readonly motivo: string,
    readonly detenido: boolean,
    /** El SII ya asignó un rango que no quedó cargado: hay que bajarlo a mano. */
    readonly rangoAsignado: boolean = false,
    /** Ese rango, si se alcanzó a saber cuál era. */
    readonly desde: number | null = null,
    readonly hasta: number | null = null,
  ) {
    this.occurredOn = new Date();
  }
}
