import { DomainEvent } from '@shared/domain/domain-event';

export class CompraIngresada implements DomainEvent {
  readonly eventName = 'compra.ingresada';
  readonly occurredOn = new Date();

  constructor(
    public readonly aggregateId: string,
    /** `descartado` es lo que se tiró al abrir el cajón: entra y sale como merma. */
    public readonly lineas: Array<{
      productoId: string;
      cantidad: number;
      descartado?: number;
      /**
       * `true` si `cantidad` viene en bultos ("2 sacos") y hay que convertirla
       * a la unidad de venta. Lo hace inventario, que es quien conoce la
       * presentación del producto. Sin esto, la factura del proveedor —que
       * viene en cajas y sacos casi siempre— metía 2 donde iban 50.
       */
      enBultos?: boolean;
      /** En qué presentación viene (la caja de 24): la conversión usa esa. */
      presentacionId?: string | null;
      /**
       * El costo de la factura, NETO SIN IVA, en la MISMA unidad que
       * `cantidad` (o sea, por bulto si `enBultos`). Si la factura cobró
       * impuesto a las bebidas, va sumado: ese no se recupera y es costo.
       *
       * Lo consume inventario para recalcular el costo del producto por
       * promedio ponderado. El IVA de compra es crédito fiscal, no costo:
       * meterlo inflaría el costo un 19% y haría que productos que ganan plata
       * parezcan que pierden.
       *
       * VIAJA COMO NÚMERO PLANO Y NO COMO `Money` a propósito. `Money.toJSON`
       * lo serializa como `{ pesos }`, así que por el outbox llegaría un objeto
       * y por el camino rápido el value object vivo: el consumidor vería dos
       * formas distintas del mismo evento según por dónde entró. Ya pasó con
       * `producto.precio-actualizado`, que tuvo que tiparse a mano.
       *
       * Opcional: los eventos que ya estaban encolados en el outbox cuando esto
       * se desplegó no lo traen, y esas compras simplemente no ponderan.
       */
      precioUnitarioNeto?: number;
    }>
  ) {}
}
