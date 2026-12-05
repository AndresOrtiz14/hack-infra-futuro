import { productosApi } from '../api/productos'
import type { ApiDeReceta } from '../components/Receta'

/**
 * La receta, por la puerta del PRODUCTO.
 *
 * Pide el módulo de recetas y no el de ventas: el panadero carga recetas y no
 * vende.
 *
 * Vive acá y no en una página porque la usan dos pantallas: la ficha del
 * producto y la lista de Recetas. Escrita en cada una serían dos adaptadores
 * que se van separando.
 */
export const RECETA_POR_EL_PRODUCTO: ApiDeReceta = {
  leer: (productoId) => productosApi.receta(productoId),
  guardar: (productoId, insumos) => productosApi.guardarReceta(productoId, insumos),
  borrar: (productoId) => productosApi.borrarReceta(productoId),
}
