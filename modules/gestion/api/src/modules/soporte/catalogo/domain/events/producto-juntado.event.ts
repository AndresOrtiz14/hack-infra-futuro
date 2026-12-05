import { DomainEvent } from '@shared/domain/domain-event';

/**
 * Una ficha que estaba cargada aparte pasó a ser una presentación de otra: el
 * six-pack que tenía su propio stock ahora es el six-pack de la lata.
 *
 * Se registra en el producto BASE (el que se queda). Lo escucha inventario para
 * pasar las existencias del viejo, convertidas a la unidad base, en cada local;
 * y la bitácora, porque mueve stock y deja una ficha inactiva.
 */
export class ProductoJuntado implements DomainEvent {
  readonly eventName = 'producto.juntado';
  readonly occurredOn = new Date();

  constructor(
    /** El producto base, el que se queda. */
    readonly aggregateId: string,
    readonly nombre: string,
    /** La ficha que se juntó y quedó inactiva. */
    readonly productoViejoId: string,
    readonly nombreViejo: string,
    readonly presentacionId: string,
    readonly nombrePresentacion: string,
    /** Cuánto de la unidad base trae una del viejo: el factor para pasar el stock. */
    readonly equivalencia: number,
    /**
     * Lo que le costaba una de la ficha vieja, en pesos y sin IVA (`null` sin
     * costo cargado). Con él, inventario pondera el costo de la base con el
     * stock que entra (revisión del 24-10).
     */
    readonly costoViejo: number | null = null,
  ) {}
}
