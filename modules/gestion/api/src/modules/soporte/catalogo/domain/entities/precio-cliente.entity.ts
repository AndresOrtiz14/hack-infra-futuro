import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { PrecioClienteEnCeroException, PrecioInvalidoException } from '../../catalogo.exceptions';

export interface PrecioClienteProps {
  /** Referencia por id al Producto de este módulo. */
  productoId: UniqueEntityId;
  /** Referencia por id al cliente (agregado de otro módulo — nunca la entidad). */
  clienteId: UniqueEntityId;
  precio: Money;
}

/**
 * Override de precio por cliente (la "lista de precios" de la
 * verdulería como vista sobre catálogo global + overrides). Solo tiene sentido
 * en rubros con el flag `preciosPorCliente` de tenancy (RN-12); ese flag lo
 * valida la capa de aplicación, no este agregado.
 *
 * Resolución de precio (caso de uso): override si existe, si no el precio
 * base de Producto.
 *
 * Sin eventos de dominio por ahora: es un ajuste administrativo sin
 * consumidores (decisión documentada en spec.md, pregunta abierta).
 */
export class PrecioCliente extends AggregateRoot<PrecioClienteProps> {
  private constructor(props: PrecioClienteProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(
    productoId: UniqueEntityId,
    clienteId: UniqueEntityId,
    precio: Money,
  ): PrecioCliente {
    PrecioCliente.validarPrecio(precio);
    return new PrecioCliente({ productoId, clienteId, precio });
  }

  static desdePersistencia(props: PrecioClienteProps, id: UniqueEntityId): PrecioCliente {
    return new PrecioCliente(props, id);
  }

  get productoId(): UniqueEntityId {
    return this.props.productoId;
  }

  get clienteId(): UniqueEntityId {
    return this.props.clienteId;
  }

  get precio(): Money {
    return this.props.precio;
  }

  /** RN-11: el override es mayor que $0 (ver `PrecioClienteEnCeroException`). */
  actualizarPrecio(nuevo: Money): void {
    PrecioCliente.validarPrecio(nuevo);
    this.props.precio = nuevo;
  }

  private static validarPrecio(precio: Money): void {
    if (precio.esNegativo()) {
      throw new PrecioInvalidoException(precio);
    }
    if (precio.esCero()) {
      throw new PrecioClienteEnCeroException();
    }
  }
}
