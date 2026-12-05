import { Entity } from '@shared/domain/entity';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import {
  CantidadItemRemitoInvalidaException,
  DescripcionItemRemitoVaciaException,
  PrecioUnitarioRemitoNegativoException,
} from '../../despacho.exceptions';

export interface ItemRemitoProps {
  /** Referencia al catálogo por id; null = renglón libre (no toca stock ni catálogo). */
  productoId: UniqueEntityId | null;
  /** Snapshot de la descripción al despachar — la guía se lee sin depender del catálogo (RN-03). */
  descripcion: string;
  /** Cantidad despachada; admite decimales (ej. 12.5 kg). Siempre > 0 y finita (RN-02). */
  cantidad: number;
  /**
   * Precio unitario en CLP, OPCIONAL (RN-04): la guía de despacho puede salir
   * sin valorizar y ponerle precio recién al facturar. En la referencia Django
   * el campo tenía default 0 — acá null lo dice explícito (sin valorizar ≠ gratis).
   */
  precioUnitario: Money | null;
}

export interface CrearItemRemito {
  productoId?: UniqueEntityId | null;
  descripcion: string;
  cantidad: number;
  precioUnitario?: Money | null;
}

/**
 * Renglón de un remito. Entidad hija: solo vive dentro de su agregado Remito,
 * que es quien decide si el remito admite modificaciones (RN-01).
 */
export class ItemRemito extends Entity<ItemRemitoProps> {
  private constructor(props: ItemRemitoProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(datos: CrearItemRemito): ItemRemito {
    if (typeof datos.descripcion !== 'string' || datos.descripcion.trim() === '') {
      throw new DescripcionItemRemitoVaciaException();
    }
    if (typeof datos.cantidad !== 'number' || !Number.isFinite(datos.cantidad) || datos.cantidad <= 0) {
      throw new CantidadItemRemitoInvalidaException(datos.cantidad);
    }
    const precioUnitario = datos.precioUnitario ?? null;
    if (precioUnitario !== null && precioUnitario.esNegativo()) {
      throw new PrecioUnitarioRemitoNegativoException(precioUnitario.pesos);
    }
    return new ItemRemito({
      productoId: datos.productoId ?? null,
      descripcion: datos.descripcion.trim(),
      cantidad: datos.cantidad,
      precioUnitario,
    });
  }

  static desdePersistencia(props: ItemRemitoProps, id: UniqueEntityId): ItemRemito {
    return new ItemRemito(props, id);
  }

  get productoId(): UniqueEntityId | null {
    return this.props.productoId;
  }

  get descripcion(): string {
    return this.props.descripcion;
  }

  get cantidad(): number {
    return this.props.cantidad;
  }

  get precioUnitario(): Money | null {
    return this.props.precioUnitario;
  }

  /** RN-04: tiene precio asignado (incluso $0 explícito cuenta como valorizado). */
  estaValorizado(): boolean {
    return this.props.precioUnitario !== null;
  }

  /**
   * RN-04: subtotal = precio unitario × cantidad, redondeado al peso (CLP sin
   * centavos). Null si el ítem aún no está valorizado.
   */
  subtotal(): Money | null {
    if (this.props.precioUnitario === null) {
      return null;
    }
    return this.props.precioUnitario.multiplicarPor(this.props.cantidad);
  }
}
