import { DomainEvent } from '@shared/domain/domain-event';

/** Un renglón de la boleta que quedó bajo la lista más allá del tope. */
export interface RenglonBajoLaLista {
  descripcion: string;
  cantidad: number;
  /** Cuánto bajo la lista, en %, con un decimal. */
  porcentaje: number;
  /** El precio por unidad con que se comparó, o `null` si fue un descuento escrito a mano. */
  precioDeLista: number | null;
}

/**
 * LA CAJA SUBIÓ UNA BOLETA YA IMPRESA CON RENGLONES BAJO LA LISTA, MÁS ALLÁ
 * DEL TOPE (hallazgo R2.4 del ciclo fiscal, 02-12-2026). La venta se acepta,
 * porque la boleta tiene folio y está en manos del cliente, pero el
 * administrador se entera por la campana y queda en la bitácora con quién
 * fue, el folio y el descuento.
 *
 * El `aggregateId` es la venta y `occurredOn` la hora en que se hizo: el
 * reintento de la misma subida da el mismo hecho y no avisa dos veces.
 */
export class VentaDeLaCajaBajoLaListaEvent implements DomainEvent {
  readonly eventName = 'venta.caja-bajo-la-lista';
  readonly occurredOn: Date;

  constructor(
    /** La venta. */
    readonly aggregateId: string,
    readonly folio: number,
    readonly correlativo: number,
    readonly dispositivoId: string,
    /** El tope del negocio, en %. */
    readonly tope: number,
    readonly renglones: RenglonBajoLaLista[],
    occurredOn: Date,
    /**
     * La venta traía una autorización de un administrador, pero no alcanzaba
     * para estos renglones (hallazgo R3.2). Lo que sí cubría no está aquí.
     */
    readonly conAutorizacion: boolean = false,
  ) {
    this.occurredOn = occurredOn;
  }
}
