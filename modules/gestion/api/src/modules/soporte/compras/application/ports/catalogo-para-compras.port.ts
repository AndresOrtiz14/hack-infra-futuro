import type { CodigoIla } from '@shared/domain/impuesto-a-las-bebidas';
import { ProductoParaEmparejar } from '../../domain/factura-del-proveedor/proponer-producto';

/**
 * LO QUE COMPRAS NECESITA SABER DEL CATÁLOGO PARA EMPAREJAR UNA FACTURA.
 *
 * Nombre, códigos y cuántas unidades trae el bulto de cada producto que se
 * vende hoy. Es un puerto por la regla de siempre: compras no depende del
 * catálogo, depende de un contrato, y en las pruebas el catálogo es una lista.
 */
export abstract class CatalogoParaComprasPort {
  abstract productosActivos(): Promise<ProductoParaEmparejar[]>;

  /**
   * Le pone a cada producto el impuesto a las bebidas que trae la factura del
   * proveedor, SOLO si su ficha no tiene ninguno: lo que alguien ya puso a mano
   * no se pisa. Devuelve los ids de los que se actualizaron.
   */
  abstract guardarIlaDondeFalte(
    asignaciones: ReadonlyArray<{ productoId: string; codigoIla: CodigoIla }>,
  ): Promise<string[]>;
}
