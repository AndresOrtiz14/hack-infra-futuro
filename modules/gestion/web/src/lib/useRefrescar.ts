import { useEffect, useRef } from 'react'
import { REFRESCO_CADA_MS, tocaRefrescar, type MotivoDeRefresco } from './refrescar-lo-visible'

/**
 * Vuelve a pedir lo que está en pantalla al volver a la pestaña, al recuperar
 * la conexión y cada `cadaMs` (ver `refrescar-lo-visible`). `refrescar` suele
 * ser el `reload` de un `useFetch`, que refresca sin vaciar la pantalla.
 *
 * `activo: false` lo apaga (por ejemplo, mientras se cobra).
 */
export function useRefrescar(
  refrescar: () => void,
  { cadaMs = REFRESCO_CADA_MS, activo = true }: { cadaMs?: number; activo?: boolean } = {},
) {
  // El último `refrescar` sin meterlo en las deps: cambia en cada render y
  // volver a montar los escuchas cada vez reiniciaría el reloj sin parar.
  const actual = useRef(refrescar)
  actual.current = refrescar

  useEffect(() => {
    if (!activo) return
    let ultimo = Date.now()
    const intentar = (motivo: MotivoDeRefresco) => {
      const ahora = Date.now()
      const toca = tocaRefrescar({
        motivo,
        visible: document.visibilityState === 'visible',
        enLinea: navigator.onLine,
        ultimoMs: ultimo,
        ahoraMs: ahora,
      })
      if (!toca) return
      ultimo = ahora
      actual.current()
    }
    const alVolver = () => intentar('volvio')
    const alConectar = () => intentar('conexion')
    const reloj = window.setInterval(() => intentar('reloj'), cadaMs)
    document.addEventListener('visibilitychange', alVolver)
    window.addEventListener('online', alConectar)
    return () => {
      window.clearInterval(reloj)
      document.removeEventListener('visibilitychange', alVolver)
      window.removeEventListener('online', alConectar)
    }
  }, [cadaMs, activo])
}
