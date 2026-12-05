import { DomainEvent } from '@shared/domain/domain-event';

/**
 * CONTARON, AJUSTARON O SACARON STOCK A MANO CON UNA DIFERENCIA GRANDE
 * (re-auditoría del 19-10; la salida a mano desde el 28-11-2026): ver
 * `diferencia-grande.ts`. Lo escucha la campana del dueño. La
 * bitácora no lo anota aparte: el conteo y el ajuste ya quedan con su
 * `@Auditar`, que sabe quién fue, y con la misma plata.
 */
export class DiferenciaGrandeEnElStock implements DomainEvent {
  readonly eventName = 'stock.diferencia-grande';
  readonly occurredOn: Date;

  constructor(
    /** La toma de inventario (su clave) o el producto ajustado. */
    readonly aggregateId: string,
    /** `merma`: una salida a mano (merma o corrección) grande (revisión del 28-11-2026). */
    readonly origen: 'conteo' | 'ajuste' | 'merma',
    /** Con signo: negativo = faltó mercadería. A costo, sin IVA. */
    readonly plata: number,
    readonly plataMovida: number,
    readonly porcentaje: number,
    /** Los que más plata movieron primero, hasta diez. */
    readonly productos: Array<{ productoId: string; descripcion: string; diferencia: number; plata: number | null }>,
    readonly cuantosProductos: number,
    readonly sucursalId: string | null,
    ocurrio: Date = new Date(),
  ) {
    this.occurredOn = ocurrio;
  }
}
