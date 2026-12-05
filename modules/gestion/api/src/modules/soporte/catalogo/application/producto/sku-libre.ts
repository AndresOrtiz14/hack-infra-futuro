import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Producto } from '../../domain/entities/producto.entity';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { SkuDuplicadoException } from '../../catalogo.exceptions';

/**
 * El SKU ya normalizado, después de comprobar que no lo tiene OTRO producto del
 * negocio (activo o no: el SKU sigue siendo de esa ficha aunque esté oculta).
 * `null` o vacío pasa: es sacarlo. Se dice cuál lo tiene, como con el código de
 * barras, para que el que carga sepa dónde mirar.
 */
export async function skuLibre(
  productos: ProductoRepository,
  sku: string | null | undefined,
  exceptoId?: UniqueEntityId,
): Promise<string | null> {
  const limpio = Producto.validarSku(sku);
  if (limpio === null) return null;
  const duenio = await productos.buscarPorSku(limpio);
  if (duenio !== null && (exceptoId === undefined || !duenio.id.equals(exceptoId))) {
    throw new SkuDuplicadoException(limpio, { nombre: duenio.nombre });
  }
  return limpio;
}
