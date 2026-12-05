import { useCallback, useRef, useState } from 'react'
import { productosApi, type Producto } from '../api/productos'

/** El catálogo entero, pedido una vez y solo cuando hace falta. */
export interface CatalogoEntero {
  /** Lo último que llegó, o `null` si todavía no se pidió (o se olvidó). */
  lista: Producto[] | null
  /** Lo pide la primera vez y después devuelve lo mismo, sin volver a pedirlo. */
  traer: () => Promise<Producto[]>
  /** Después de guardar algo: la próxima vez se pide de nuevo. */
  olvidar: () => void
}

/**
 * LA LISTA ENTERA, SOLO PARA LO QUE LA NECESITA (26-11-2026).
 *
 * La pantalla Productos ya no se baja el catálogo al entrar: pide de a una
 * página. Pero tres cosas siguen necesitando todos los productos: "Bajar a
 * Excel" (baja lo que calza, no solo la página), "Vincular productos" (busca
 * los que parecen el mismo en todo el catálogo) y juntar una ficha como
 * presentación de otra (se elige cualquiera). Se pide la primera vez que se
 * usa una de las tres, y las demás veces se reusa.
 *
 * Si el pedido falla, se olvida: la próxima vez se intenta de nuevo en vez de
 * devolver el mismo error para siempre.
 */
export function useCatalogoEntero(): CatalogoEntero {
  const promesa = useRef<Promise<Producto[]> | null>(null)
  const [lista, setLista] = useState<Producto[] | null>(null)

  const traer = useCallback(() => {
    if (promesa.current === null) {
      const pedido = productosApi.listar(true)
      promesa.current = pedido
      pedido.then(
        (productos) => {
          if (promesa.current === pedido) setLista(productos)
        },
        () => {
          if (promesa.current === pedido) promesa.current = null
        },
      )
    }
    return promesa.current
  }, [])

  const olvidar = useCallback(() => {
    promesa.current = null
    setLista(null)
  }, [])

  return { lista, traer, olvidar }
}
