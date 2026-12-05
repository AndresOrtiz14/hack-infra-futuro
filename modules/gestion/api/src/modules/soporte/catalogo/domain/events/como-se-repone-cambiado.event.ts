import { DomainEvent } from '@shared/domain/domain-event';

/**
 * Cambió CÓMO SE REPONE un producto: comprándolo, o preparándolo.
 *
 * Es el evento que hace valer la regla del inventario:
 *
 *   Un producto O lleva su propio stock, O se explota por receta.
 *   Nunca las dos, nunca ninguna.
 *
 * Hasta que existió, la ficha de stock se decidía UNA SOLA VEZ en la vida del
 * producto, al crearlo (`OnProductoCreadoHandler`), y cambiar el flag después
 * no le avisaba a nadie: un plato que nació como mercadería se quedaba con su
 * ficha para siempre, y al cobrarlo se descontaba dos veces (una por la receta,
 * al salir de la cocina, y otra por su propia ficha, al emitir el documento).
 *
 * Tiene nombre propio y no viaja dentro de un `producto.actualizado` genérico
 * porque lo que dispara no es "se editó algo": es abrir o cerrar la ficha de
 * stock en todos los locales, que es una consecuencia bastante más grande que
 * corregirle el nombre a un producto.
 */
export class ComoSeReponeCambiado implements DomainEvent {
  readonly eventName = 'producto.como-se-repone-cambio';
  readonly occurredOn = new Date();

  constructor(
    readonly aggregateId: string,
    /** `true` si desde ahora lo arma la cocina, así que NO lleva existencias propias. */
    readonly sePrepara: boolean,
  ) {}
}
