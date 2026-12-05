import { EventPublisher } from '@shared/application/event-publisher';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { ActualizarPrecioProductoUseCase } from './actualizar-precio-producto.use-case';
import { ActualizarCostoProductoUseCase } from './actualizar-costo-producto.use-case';

export interface NuevoPrecio {
  productoId: string;
  /** El precio nuevo. Sin esto, el precio no se toca. */
  precio?: number;
  /**
   * El costo nuevo: lo que el verdulero pagó esa mañana en el mercado. Sin
   * esto, el costo no se toca. Va junto al precio porque es la otra mitad de
   * la decisión: sin el costo de hoy, "cuánto deja" se calcula con el de ayer.
   */
  costo?: number;
}

/** Por qué no se guardó un precio en $0, en palabras del que lo escribió. */
export const PRECIO_EN_CERO =
  'El precio no puede quedar en $0: el cajero cobraría eso. Si ya no lo vendes, desactívalo en Productos.';

export interface ResultadoRepreciar {
  actualizados: number;
  /** Los que no se pudieron cambiar, con el motivo, para mostrarlos sin frenar el resto. */
  fallidos: Array<{ productoId: string; motivo: string }>;
}

/**
 * Cambia el precio de varios productos de una sola vez.
 *
 * POR QUÉ EXISTE, si ya hay un endpoint por producto: el verdulero vuelve del
 * mercado y re-precia quince cosas. Quince llamadas sueltas desde el navegador
 * son quince viajes, y si la número ocho falla el usuario queda sin saber qué
 * quedó guardado y qué no.
 *
 * NO ES TODO O NADA a propósito: si un producto falla (lo borraron desde otra
 * pantalla, el precio es inválido), los demás se guardan igual y el que falló
 * se informa. Lo contrario obligaría a re-tipear los catorce que sí estaban
 * bien, que es peor que el problema que resuelve.
 */
export class RepreciarProductosUseCase {
  private readonly actualizarUno: ActualizarPrecioProductoUseCase;
  private readonly actualizarCosto: ActualizarCostoProductoUseCase;

  constructor(productos: ProductoRepository, publisher: EventPublisher) {
    // Se reusa el caso de uso de a uno en vez de duplicar su lógica: ahí vive
    // la validación y la publicación del evento que alimenta el historial.
    this.actualizarUno = new ActualizarPrecioProductoUseCase(productos, publisher);
    this.actualizarCosto = new ActualizarCostoProductoUseCase(productos, publisher);
  }

  async execute(precios: NuevoPrecio[]): Promise<ResultadoRepreciar> {
    const fallidos: Array<{ productoId: string; motivo: string }> = [];
    let actualizados = 0;
    for (const { productoId, precio, costo } of precios) {
      if (precio === undefined && costo === undefined) continue;
      // UN PRECIO EN $0 NO SE GUARDA (auditorías del 12-11-2026, S21 y S29). El
      // cajero cobra lo que dice la ficha, y una celda que quedó en cero
      // dejaba la Coca-Cola en $0 sin una pregunta. Se informa como los demás
      // que fallan y no se toca nada de ese producto, ni su costo: los otros se
      // guardan igual. Para dejar de venderlo, se desactiva.
      if (precio !== undefined && precio <= 0) {
        fallidos.push({ productoId, motivo: PRECIO_EN_CERO });
        continue;
      }
      try {
        // El costo primero: si el precio falla, el costo de hoy ya quedó.
        if (costo !== undefined) await this.actualizarCosto.execute({ id: productoId, costo });
        // Cambiar precios escribe muchos de una vez y se revisa en su propia
        // tabla: la pregunta de uno en uno de Productos no aplica acá.
        if (precio !== undefined) await this.actualizarUno.execute({ id: productoId, precio, confirmarPrecio: true });
        actualizados += 1;
      } catch (error) {
        fallidos.push({
          productoId,
          motivo: error instanceof Error ? error.message : 'No se pudo actualizar',
        });
      }
    }
    return { actualizados, fallidos };
  }
}
