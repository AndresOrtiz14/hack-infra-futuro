import { useEffect, useState } from 'react'
import { traspasosApi, type LocalDelTraspaso } from '../api/traspasos'
import { useAuth } from './auth'
import { useSucursal } from './sucursal'
import { localesParaTraspasar, tieneElModulo } from './traspasos'

/** Una sola pregunta por carga de la página: los locales no cambian a cada rato. */
let enCurso: Promise<LocalDelTraspaso[]> | null = null

/**
 * LOS LOCALES ABIERTOS DEL NEGOCIO, para el traspaso.
 *
 * No sale del selector de arriba: a quien no es administrador el servidor le
 * da solo su local ahí (no se puede mover), y con eso el botón Traspasos no
 * aparecía y no había a dónde mandar. Con un servidor de antes (sin la ruta),
 * cae a lo que trae el selector. `null` mientras no se sabe.
 */
export function useLocalesDelNegocio(): LocalDelTraspaso[] | null {
  const { config } = useAuth()
  const { local } = useSucursal()
  const conModulo = tieneElModulo(config?.modulosActivos)
  const [locales, setLocales] = useState<LocalDelTraspaso[] | null>(null)

  useEffect(() => {
    if (!conModulo) {
      setLocales([])
      return
    }
    let vivo = true
    enCurso ??= traspasosApi.locales().catch((e: unknown) => {
      enCurso = null
      throw e
    })
    enCurso
      .then((l) => vivo && setLocales(localesParaTraspasar(l, local)))
      .catch(() => vivo && setLocales(localesParaTraspasar('no-contesto', local)))
    return () => {
      vivo = false
    }
  }, [conModulo, local])

  return locales
}
