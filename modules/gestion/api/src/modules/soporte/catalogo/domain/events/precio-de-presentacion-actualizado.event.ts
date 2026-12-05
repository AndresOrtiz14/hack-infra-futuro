import { DomainEvent } from '@shared/domain/domain-event';
import { Money } from '@shared/domain/value-objects/money.vo';

/**
 * Cambió lo que se cobra por una presentación (el six-pack, la caja), o se
 * agregó una nueva con su precio.
 *
 * Existe porque el precio de la presentación es tan precio como el del
 * producto: cambiar el six-pack de $6.500 a $5.000 no dejaba rastro en la
 * bitácora, mientras que cambiar el de la lata sí (revisión del 24-10). Se
 * anota con lo que de verdad se cobra por una: el cargado, o el de la unidad
 * base por lo que trae.
 */
export class PrecioDePresentacionActualizado implements DomainEvent {
  readonly eventName = 'producto.precio-de-presentacion-actualizado';
  readonly occurredOn = new Date();

  constructor(
    readonly aggregateId: string,
    readonly presentacionId: string,
    readonly nombrePresentacion: string,
    /** `null` cuando la presentación es nueva. */
    readonly precioAnterior: Money | null,
    readonly precioNuevo: Money,
  ) {}
}
