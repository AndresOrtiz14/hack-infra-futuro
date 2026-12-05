import { DomainEvent } from '@shared/domain/domain-event';

/** Renglón despachado, en formato plano para los consumidores del evento. */
export interface ItemRemitoDespachado {
  /** Null = renglón libre: inventario lo ignora (no hay stock que mover). */
  readonly productoId: string | null;
  readonly cantidad: number;
}

/**
 * Un renglón como lo dice el papel de la guía: lo que necesita fiscal para
 * emitirla electrónica (DTE 52).
 */
export interface LineaDeLaGuiaDespachada {
  readonly numeroLinea: number;
  /** Para que la guía sepa si el producto va sin IVA. Null = renglón libre. */
  readonly productoId?: string | null;
  readonly descripcion: string;
  readonly cantidad: number;
  /** El precio por unidad CON IVA, el que se le prometió al cliente; `null` sin valorizar. */
  readonly precioUnitarioBruto: number | null;
}

/**
 * Un remito pasó de borrador a emitido con su correlativo asignado: la
 * mercadería sale de bodega. El módulo inventario lo escucha y descuenta el
 * stock de cada ítem con productoId (motivo 'remito'), y fiscal emite la guía
 * electrónica si el negocio emite y tiene folios de guía (24-10-2026).
 */
export class RemitoEmitido implements DomainEvent {
  readonly eventName = 'remito.emitido';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    readonly clienteId: string,
    readonly numero: number,
    readonly items: ReadonlyArray<ItemRemitoDespachado>,
    /** Opcional: los eventos de antes del 24-10-2026 no la traen. */
    readonly lineas?: ReadonlyArray<LineaDeLaGuiaDespachada>,
  ) {
    this.occurredOn = new Date();
  }
}
