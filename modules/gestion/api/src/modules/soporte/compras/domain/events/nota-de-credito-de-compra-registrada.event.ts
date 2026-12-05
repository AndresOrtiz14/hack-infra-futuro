import { DomainEvent } from '@shared/domain/domain-event';
import { Money } from '@shared/domain/value-objects/money.vo';

/**
 * Llegó la nota de crédito del proveedor.
 *
 * Es su propio evento y no `compra.ingresada` porque hace lo contrario: no
 * entra mercadería, sale (si se devolvió) y el costo baja. Inventario la
 * escucha para sacar el stock y corregir el costo.
 */
export class NotaDeCreditoDeCompraRegistrada implements DomainEvent {
  readonly eventName = 'compra.nota-credito';
  readonly occurredOn = new Date();

  constructor(
    readonly aggregateId: string,
    readonly proveedorId: string,
    /** La factura que corrige, o null si no se encontró. */
    readonly facturaReferenciaId: string | null,
    /** `true`: la mercadería volvió al proveedor y sale del stock. `false`: solo rebaja el precio. */
    readonly devuelveMercaderia: boolean,
    readonly lineas: Array<{
      productoId: string;
      cantidad: number;
      enBultos: boolean;
      /** En qué presentación viene: la conversión usa esa. */
      presentacionId?: string | null;
      /** La plata de la línea, NETA y en pesos (lo que se rebaja del costo). */
      netoLinea: number;
    }>,
    readonly total: Money,
  ) {}
}
