import { DomainEvent } from '@shared/domain/domain-event';
import { Money } from '@shared/domain/value-objects/money.vo';

/** Un producto nuevo entró al catálogo del tenant. */
export class ProductoCreado implements DomainEvent {
  readonly eventName = 'producto.creado';
  readonly occurredOn = new Date();

  constructor(
    readonly aggregateId: string,
    readonly nombre: string,
    readonly codigo: string | null,
    readonly precio: Money,
    /**
     * `true` cuando lo arma la cocina. Viaja en el evento para que inventario
     * NO le abra ficha de stock: un plato no tiene existencias propias, y una
     * ficha vacía que nunca se mueve solo ensucia la pantalla de Stock.
     */
    readonly sePrepara: boolean = false,
    /**
     * Lo que había en el local donde se creó, cuando se sabe (la carga inicial
     * desde Excel). No es un dato del producto: viaja para que inventario le
     * abra la ficha de ESE local con esa cantidad, por el mismo camino que
     * `POST /inventario/stock` con `cantidadInicial`. `null` = en 0, como siempre.
     */
    readonly stockInicial: number | null = null,
  ) {}
}
