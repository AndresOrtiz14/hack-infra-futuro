import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ErrorDeInventario } from '../../inventario.exceptions';

export class CantidadDeVencimientoInvalidaException extends ErrorDeInventario {
  readonly code = 'CANTIDAD_VENCIMIENTO_INVALIDA';

  constructor() {
    super('La cantidad que vence tiene que ser mayor que cero.');
  }
}

export class VencimientoYaCerradoException extends ErrorDeInventario {
  readonly code = 'VENCIMIENTO_YA_CERRADO';

  constructor() {
    super('Ese lote ya se cerró: o se dio de baja o se marcó como vendido.');
  }
}

/** Vigente = todavía está en góndola y hay que mirarlo. */
export type EstadoVencimiento = 'vigente' | 'dado_de_baja' | 'vendido';

export interface VencimientoProps {
  productoId: UniqueEntityId;
  /** Cuánto llegó de ese lote, en la unidad de venta del producto. */
  cantidad: number;
  /** El día hasta el que sirve. Solo la fecha: la hora no existe en un envase. */
  fecha: Date;
  estado: EstadoVencimiento;
  anotadoEn: Date;
  cerradoEn: Date | null;
}

/**
 * HASTA CUÁNDO DURA LO QUE LLEGÓ.
 *
 * Es plata que el almacén tira todos los meses sin verla: el yogurt que vence
 * el jueves, el fiambre que se pasa el fin de semana. El sistema no tenía dónde
 * anotarlo, así que el único aviso era abrir la heladera y mirar.
 *
 * QUÉ ES Y QUÉ NO ES. Esto es un RECORDATORIO de lo que llegó y hasta cuándo
 * dura, no un control de lotes: el stock se sigue llevando igual que siempre,
 * en un solo número por producto, y este registro no lo toca. No intenta
 * adivinar cuál de los dos lotes se vendió, porque para eso el mostrador
 * tendría que elegir lote en cada venta, y eso en un almacén con cola en la
 * puerta no lo hace nadie.
 *
 * Lo que sí hace es avisar a tiempo y, cuando llega el día, dar de baja lo que
 * quedó en un toque: ahí recién baja el stock, como merma, que es donde esa
 * plata perdida tiene que aparecer.
 */
export class Vencimiento extends AggregateRoot<VencimientoProps> {
  private constructor(props: VencimientoProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static anotar(datos: {
    productoId: string;
    cantidad: number;
    fecha: Date;
    anotadoEn?: Date;
  }): Vencimiento {
    if (!Number.isFinite(datos.cantidad) || datos.cantidad <= 0) {
      throw new CantidadDeVencimientoInvalidaException();
    }
    return new Vencimiento({
      productoId: UniqueEntityId.desde(datos.productoId),
      cantidad: datos.cantidad,
      fecha: datos.fecha,
      estado: 'vigente',
      anotadoEn: datos.anotadoEn ?? new Date(),
      cerradoEn: null,
    });
  }

  static desdePersistencia(props: VencimientoProps, id: UniqueEntityId): Vencimiento {
    return new Vencimiento(props, id);
  }

  get productoId(): UniqueEntityId {
    return this.props.productoId;
  }

  get cantidad(): number {
    return this.props.cantidad;
  }

  get fecha(): Date {
    return this.props.fecha;
  }

  get estado(): EstadoVencimiento {
    return this.props.estado;
  }

  get anotadoEn(): Date {
    return this.props.anotadoEn;
  }

  get cerradoEn(): Date | null {
    return this.props.cerradoEn;
  }

  /**
   * Se perdió: se pasó la fecha y lo que quedaba se tira.
   *
   * La baja del stock NO la hace el lote, la hace inventario con motivo merma.
   * Acá solo queda que este lote ya no hay que mirarlo más.
   */
  darDeBaja(cuando?: Date): void {
    this.exigirVigente();
    this.props.estado = 'dado_de_baja';
    this.props.cerradoEn = cuando ?? new Date();
  }

  /**
   * Se vendió antes de vencer, que es lo que uno quiere que pase.
   *
   * No mueve stock: esa mercadería ya salió por la venta. Lo único que cambia
   * es que deja de aparecer en la lista de lo que hay que mirar. Sin esto, el
   * aviso quedaba prendido para siempre sobre algo que ya no está, y a la
   * semana el comerciante deja de mirar la pantalla entera.
   */
  marcarVendido(cuando?: Date): void {
    this.exigirVigente();
    this.props.estado = 'vendido';
    this.props.cerradoEn = cuando ?? new Date();
  }

  private exigirVigente(): void {
    if (this.props.estado !== 'vigente') {
      throw new VencimientoYaCerradoException();
    }
  }
}
