import { useState } from 'react'
import { inventarioApi, type ProductoEnUnLocal } from '../api/inventario'
import { useFetch } from '../lib/useFetch'
import { toast } from '../lib/toast'
import { cantidad as cantidadConUnidad } from '../lib/format'

/**
 * EN QUÉ LOCALES SE VENDE ESTE PRODUCTO (24-10-2026). Va en la ficha del
 * producto y solo con más de un local abierto. Apagado en un local no aparece
 * en el mostrador ni en el conteo de ese local, y lo que hay ahí se conserva:
 * se vuelve a prender y sigue igual. Cada casilla se guarda al marcarla.
 */
export function DondeSeVende({ productoId, unidad }: { productoId: string; unidad: string }) {
  const localesQ = useFetch<ProductoEnUnLocal[]>(() => inventarioApi.dondeSeVende(productoId), [productoId])
  const [guardando, setGuardando] = useState<string | null>(null)
  const locales = localesQ.data ?? []
  if (locales.length <= 1) return null

  async function cambiar(local: ProductoEnUnLocal, seVende: boolean) {
    setGuardando(local.sucursalId)
    try {
      await inventarioApi.cambiarDondeSeVende(productoId, local.sucursalId, seVende)
      localesQ.setData(locales.map((l) => (l.sucursalId === local.sucursalId ? { ...l, seVende } : l)))
      toast(seVende ? `Se vende de nuevo en ${local.nombre}` : `Ya no se vende en ${local.nombre}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo guardar', 'error')
    } finally {
      setGuardando(null)
    }
  }

  return (
    <fieldset className="mt-4 space-y-1 border-t border-linea pt-4">
      <legend className="text-sm font-medium text-tinta">Dónde se vende</legend>
      {locales.map((l) => (
        <label key={l.sucursalId} className="flex min-h-11 items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={l.seVende}
            disabled={guardando !== null}
            onChange={(e) => void cambiar(l, e.target.checked)}
          />
          <span className="flex-1">{l.nombre}</span>
          {l.cantidad !== null && l.cantidad !== 0 && (
            <span className="text-gris">hay {cantidadConUnidad(l.cantidad, unidad)}</span>
          )}
        </label>
      ))}
      <span className="block text-sm text-gris">
        Donde lo desmarques no aparece para vender ni para contar. Lo que hay ahí se conserva.
      </span>
    </fieldset>
  )
}
