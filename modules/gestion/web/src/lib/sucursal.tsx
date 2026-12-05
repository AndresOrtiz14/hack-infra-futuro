import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { CONSOLIDADO, tokens } from '../api/client'
import { otraPestanaCambioElLocal } from './local-en-otra-pestana'
import { LocalCambiadoEnOtraPestana } from '../components/LocalCambiadoEnOtraPestana'
import { sucursalesApi, type LocalActivo } from '../api/sucursales'
import { hayQueElegirLocal } from './local-para-operar'
import { ajustarAlLocalActivo } from './local-guardado'
import { PRECARGA_DEL_LOCAL_ACTIVO, tomarPrecarga } from './precarga'

interface EstadoLocal {
  local: LocalActivo | null
  cargando: boolean
  /** El nombre para mostrar en el encabezado. */
  nombre: string
  /** `null` para pasar al consolidado. */
  cambiar: (sucursalId: string | null) => void
  refrescar: () => Promise<void>
}

const LocalContext = createContext<EstadoLocal | null>(null)

/**
 * En qué local está trabajando la sesión.
 *
 * Vive acá arriba y no en cada pantalla porque lo consultan el selector del
 * encabezado, el aviso de "estás mirando todos los locales" y las pantallas que
 * tienen que deshabilitar acciones en el consolidado (vender, cobrar, mover
 * stock: todas salen de un local concreto).
 *
 * El backend es el que MANDA: al vendedor con local asignado le ignora el
 * header, así que lo que se muestra siempre sale de `/sucursales/activa` y no
 * de lo que el front creía tener guardado.
 */
export function SucursalProvider({ children }: { children: ReactNode }) {
  const [local, setLocal] = useState<LocalActivo | null>(null)
  const [cargando, setCargando] = useState(true)
  /** El local con que esta pestaña cargó sus pantallas, como lo guarda el navegador. */
  const elDeEstaPestana = useRef<string | null>(tokens.sucursal)
  /** Otra pestaña se cambió de local y esta quedó mostrando el anterior (#145). */
  const [cambioEnOtraPestana, setCambioEnOtraPestana] = useState(false)

  const refrescar = useCallback(async () => {
    if (!tokens.access) {
      setLocal(null)
      setCargando(false)
      return
    }
    try {
      // La primera vez toma el pedido que lanzó `AuthProvider` al arrancar (ver
      // `lib/precarga`); las siguientes van a la red.
      const { local: activo, guardar } = ajustarAlLocalActivo(
        await tomarPrecarga(PRECARGA_DEL_LOCAL_ACTIVO, () => sucursalesApi.activa()),
      )
      if (guardar !== undefined) tokens.setSucursal(guardar)
      elDeEstaPestana.current = tokens.sucursal
      setLocal(activo)
    } catch {
      // Un negocio sin permiso para verlos, o el backend caído: se sigue
      // trabajando igual, sin selector.
      setLocal(null)
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    void refrescar()
  }, [refrescar])

  // LAS OTRAS PESTAÑAS SE ENTERAN (29-11-2026). El navegador le avisa a esta
  // cuando otra cambia el local guardado; si ya no es el que esta cargó, se
  // tapa la pantalla y se pide recargar (ver `lib/local-en-otra-pestana`).
  useEffect(() => {
    const alCambiarLoGuardado = (evento: StorageEvent) => {
      if (otraPestanaCambioElLocal(evento, elDeEstaPestana.current)) setCambioEnOtraPestana(true)
    }
    window.addEventListener('storage', alCambiarLoGuardado)
    return () => window.removeEventListener('storage', alCambiarLoGuardado)
  }, [])

  const cambiar = useCallback((sucursalId: string | null) => {
    tokens.setSucursal(sucursalId ?? CONSOLIDADO)
    // Recarga entera y no un refetch: cada pantalla ya trae datos de un local, y
    // dejarlas mezcladas mientras cada una decide si recargar es peor que el
    // parpadeo de un reload.
    window.location.reload()
  }, [])

  const nombre =
    local === null
      ? ''
      : local.alcance === 'consolidado'
        ? 'Todos los locales'
        : (local.disponibles.find((s) => s.id === local.sucursalId)?.nombre ?? 'Local')

  return (
    <LocalContext.Provider value={{ local, cargando, nombre, cambiar, refrescar }}>
      {children}
      {cambioEnOtraPestana && <LocalCambiadoEnOtraPestana alRecargar={() => window.location.reload()} />}
    </LocalContext.Provider>
  )
}

export function useSucursal(): EstadoLocal {
  const ctx = useContext(LocalContext)
  if (ctx === null) throw new Error('useSucursal fuera de SucursalProvider')
  return ctx
}

/**
 * `true` cuando se está mirando el negocio entero y por lo tanto NO se puede
 * operar. Lo usan las pantallas para avisar antes de que el backend responda
 * "elige en qué local estás trabajando".
 */
export function useEsConsolidado(): boolean {
  const { local } = useSucursal()
  return hayQueElegirLocal(local)
}
