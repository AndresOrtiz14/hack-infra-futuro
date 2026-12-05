import type { ReactNode } from 'react'
import type { Producto } from '../api/productos'
import type { CatalogoEntero } from '../lib/useCatalogoEntero'
import { useFetch } from '../lib/useFetch'
import { ErrorBox, Modal } from './ui'

/**
 * LO QUE NECESITA EL CATÁLOGO ENTERO, ABIERTO CUANDO LLEGA.
 *
 * Vincular productos y juntar una ficha como presentación de otra eligen entre
 * todos los productos, y la pantalla ya no los tiene: tiene una página (ver
 * `lib/useCatalogoEntero`). Mientras llegan se muestra un aviso en su lugar; si
 * ya habían llegado antes, se abre al tiro, sin el aviso de por medio.
 */
export function ConElCatalogoEntero({
  catalogo,
  onClose,
  children,
}: {
  catalogo: CatalogoEntero
  onClose: () => void
  children: (productos: Producto[]) => ReactNode
}) {
  const pedido = useFetch(catalogo.traer, [catalogo.traer])
  const productos = pedido.data ?? catalogo.lista
  if (productos) return <>{children(productos)}</>
  return (
    <Modal open onClose={onClose} title="Un momento">
      {pedido.error ? (
        <ErrorBox message={pedido.error} />
      ) : (
        <p className="text-sm text-gris" aria-live="polite">
          Trayendo la lista completa de productos…
        </p>
      )}
    </Modal>
  )
}
