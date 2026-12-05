import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { OperacionDeServicioInvalidaException } from './servicio-de-terceros.entity';

export interface OperacionDeServicioProps {
  servicioId: UniqueEntityId;
  /** Cómo se llamaba el servicio ese día: el nombre puede cambiar después. */
  nombreServicio: string;
  /** Lo que el cliente dejó sobre el mostrador. */
  recibido: number;
  /** Lo que se queda el negocio. Lo demás hay que rendirlo. */
  comision: number;
  /** Un dato para encontrarla después: el número de teléfono, el de la cuenta. */
  referencia: string | null;
  cuentaId: UniqueEntityId;
  medioPago: string;
  fecha: Date;
  /** Cuándo se anuló por estar mal anotada. `null` (o ausente) = vigente. */
  anuladaEn?: Date | null;
  motivoAnulacion?: string | null;
}

/**
 * UNA recarga, UN pago de cuenta.
 *
 * Guarda las dos plata separadas, que es lo único que importa: lo que entró al
 * cajón y lo que de eso es del negocio. La diferencia es lo que hay que
 * rendirle a la compañía, y es el número que el comerciante necesita saber
 * antes de gastarse la plata que tiene en la mano.
 */
export class OperacionDeServicio extends AggregateRoot<OperacionDeServicioProps> {
  private constructor(props: OperacionDeServicioProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static registrar(datos: {
    servicioId: string;
    nombreServicio: string;
    recibido: number;
    comision: number;
    referencia?: string | null;
    cuentaId: string;
    medioPago: string;
    fecha?: Date;
  }, id?: UniqueEntityId): OperacionDeServicio {
    const recibido = Math.round(datos.recibido);
    if (!Number.isFinite(recibido) || recibido <= 0) {
      throw new OperacionDeServicioInvalidaException(
        'El monto que deja el cliente tiene que ser mayor que cero.',
      );
    }
    const comision = Math.round(datos.comision);
    if (comision < 0 || comision > recibido) {
      throw new OperacionDeServicioInvalidaException(
        'La comisión no puede ser negativa ni mayor que lo que dejó el cliente.',
      );
    }
    return new OperacionDeServicio({
      servicioId: UniqueEntityId.desde(datos.servicioId),
      nombreServicio: datos.nombreServicio,
      recibido,
      comision,
      referencia: datos.referencia?.trim() || null,
      cuentaId: UniqueEntityId.desde(datos.cuentaId),
      medioPago: datos.medioPago,
      fecha: datos.fecha ?? new Date(),
    }, id);
  }

  static desdePersistencia(props: OperacionDeServicioProps, id: UniqueEntityId): OperacionDeServicio {
    return new OperacionDeServicio(props, id);
  }

  get servicioId(): UniqueEntityId {
    return this.props.servicioId;
  }

  get nombreServicio(): string {
    return this.props.nombreServicio;
  }

  get recibido(): number {
    return this.props.recibido;
  }

  get comision(): number {
    return this.props.comision;
  }

  /** Lo que hay que rendirle a la compañía: no es plata del negocio. */
  get aRendir(): number {
    return this.props.recibido - this.props.comision;
  }

  get referencia(): string | null {
    return this.props.referencia;
  }

  get cuentaId(): UniqueEntityId {
    return this.props.cuentaId;
  }

  get medioPago(): string {
    return this.props.medioPago;
  }

  get fecha(): Date {
    return this.props.fecha;
  }

  get anuladaEn(): Date | null {
    return this.props.anuladaEn ?? null;
  }

  get motivoAnulacion(): string | null {
    return this.props.motivoAnulacion ?? null;
  }

  get vigente(): boolean {
    return this.anuladaEn === null;
  }

  /**
   * LA RECARGA MAL ANOTADA SE ANULA, NO SE BORRA.
   *
   * Antes no había cómo: una recarga de $10.000 anotada como $100.000 dejaba
   * el arqueo descuadrado y el "a rendir" inflado para siempre. Se anula con
   * motivo (y la clave de un administrador, que la pide el caso de uso), la
   * plata sale del cajón con un movimiento al revés, y la operación queda a la
   * vista como anulada.
   */
  anular(motivo: string, cuando: Date): void {
    if (this.anuladaEn !== null) {
      throw new OperacionDeServicioInvalidaException('Esa operación ya estaba anulada.');
    }
    const limpio = motivo.trim();
    if (limpio === '') {
      throw new OperacionDeServicioInvalidaException('Para anular la operación hay que decir por qué.');
    }
    this.props.anuladaEn = cuando;
    this.props.motivoAnulacion = limpio.slice(0, 200);
  }
}
