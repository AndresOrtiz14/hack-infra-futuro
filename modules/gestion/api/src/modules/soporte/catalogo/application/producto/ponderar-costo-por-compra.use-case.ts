import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import type { OrigenDelCosto } from '../../domain/events/costo-actualizado.event';

export interface PonderarCostoPorCompraInput {
  productoId: string;
  /** Lo que había en la ficha ANTES de esta entrada, en unidades de venta. */
  saldoPrevio: number;
  /** Lo que entró, ya convertido a unidades de venta. */
  unidadesIngresadas: number;
  /** La plata de esa línea de la factura, neta y en pesos. */
  netoPagado: number;
  /**
   * La referencia de la entrada de stock que dispara esta ponderación (la
   * misma `compra:{facturaId}:{índice}` del kardex). Es la marca de
   * idempotencia: la reentrega del mismo evento no pondera dos veces, y el
   * reintento de una compra caída a mitad de camino puede ponderar tarde sin
   * miedo. `null` deja la ponderación sin marca (solo tests y llamadas a mano).
   */
  referenciaId?: string | null;
  /**
   * De dónde sale, para el historial: la compra (por defecto) o el stock que
   * entró al juntar otra ficha como presentación de esta.
   */
  origen?: Extract<OrigenDelCosto, 'compra' | 'juntar'>;
}

/**
 * Recalcula el costo del producto con lo que acaba de entrar.
 *
 * Lo dispara INVENTARIO cuando ingresa mercadería por una compra, porque el
 * saldo previo solo lo conoce él. La cuenta vive en el agregado `Producto`,
 * que es el dueño del costo.
 *
 * TODO PASA BAJO EL CANDADO DE LA FILA DEL PRODUCTO
 * (`aplicarCostoDeCompraAtomico`): leer el costo, ponderarlo y escribirlo —
 * junto con su renglón de historial, que lleva la referencia y es la marca de
 * idempotencia. El camino viejo (leer sin lock + reescribir la fila entera)
 * dejaba que dos facturas simultáneas se pisaran el costo y que el reintento
 * de una compra lo aplicara dos veces o nunca.
 *
 * SIGUE SIN FALLAR HACIA AFUERA POR DATOS: si el producto no existe, no hay
 * nada que recalcular y se vuelve en silencio (la mercadería ya entró y ese es
 * un hecho consumado). El error de INFRAESTRUCTURA sí sube: con la marca, el
 * reintento del buzón completa la ponderación que faltó sin duplicarla.
 */
export class PonderarCostoPorCompraUseCase {
  constructor(private readonly productos: ProductoRepository) {}

  async execute(input: PonderarCostoPorCompraInput): Promise<void> {
    await this.productos.aplicarCostoDeCompraAtomico(
      UniqueEntityId.desde(input.productoId),
      input.referenciaId ?? null,
      (producto) =>
        producto.ponderarCostoPorCompra({
          saldoPrevio: input.saldoPrevio,
          unidadesIngresadas: input.unidadesIngresadas,
          netoPagado: input.netoPagado,
        }),
      input.origen ?? 'compra',
    );
  }
}
