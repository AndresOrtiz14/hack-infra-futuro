import { useState } from 'react'
import { productosApi } from '../api/productos'
import { lecturaDelCambioDeCosto, type CambioDeCosto } from '../lib/historial-de-costos'
import { useFetch } from '../lib/useFetch'

/** Cuántos se ven sin abrir la lista: los últimos cambios son los que se preguntan. */
const A_LA_VISTA = 3

/**
 * DE DÓNDE SALIÓ EL COSTO, en la ficha del producto (revisión del 28-11-2026,
 * #115): "De $800 a $850 · Por la factura N° 7788 de Distribuidora Martes".
 * Sin cambios guardados, o para quien no ve el costo, no muestra nada. Con un
 * servidor de antes, que no tiene la ruta, tampoco.
 */
export function DeDondeSalioElCosto({ productoId }: { productoId: string }) {
  const { data } = useFetch<CambioDeCosto[]>(
    () => productosApi.historialDeCostos(productoId).catch(() => []),
    [productoId],
  )
  const [todos, setTodos] = useState(false)
  const cambios = data ?? []
  if (cambios.length === 0) return null
  const visibles = todos ? cambios : cambios.slice(0, A_LA_VISTA)

  return (
    <div className="rounded-lg border border-linea px-3 py-2">
      <div className="text-sm font-medium">De dónde salió el costo</div>
      <ul className="mt-1 space-y-1.5">
        {visibles.map((cambio) => {
          const lectura = lecturaDelCambioDeCosto(cambio)
          return (
            <li key={`${cambio.fecha}-${cambio.despues}`} className="text-sm">
              <span className="font-mono tabular-nums">{lectura.deCuanto}</span>
              <span className="text-gris"> · {lectura.porQue}</span>
              <div className="text-xs text-grisclaro">{lectura.cuando}</div>
            </li>
          )
        })}
      </ul>
      {cambios.length > A_LA_VISTA && (
        <button type="button" className="mt-1 min-h-8 text-sm text-acento hover:underline" onClick={() => setTodos((t) => !t)}>
          {todos ? 'Ver menos' : `Ver los ${cambios.length} cambios`}
        </button>
      )}
    </div>
  )
}
