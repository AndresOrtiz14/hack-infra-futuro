// PLANTILLA: pendiente de validación de Danilo.
import { useEffect, useRef, useState } from 'react'

/** Carga un dato async (las funciones de datos.ts). null mientras carga. Si falla, el error sube al
 *  Resguardo de la pantalla, que lo dice en simple (sin la panadería de respaldo no hay otra cosa que mostrar). */
export function useCargar<T>(fn: () => Promise<T>, deps: unknown[] = []): T | null {
  const [valor, setValor] = useState<T | null>(null)
  const [error, setError] = useState<Error | null>(null)
  useEffect(() => {
    let vivo = true
    fn().then(
      (v) => vivo && setValor(v),
      (e) => vivo && setError(e instanceof Error ? e : new Error(String(e))),
    )
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  if (error) throw error
  return valor
}

const sinMovimiento = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Cuenta de 0 al valor final en `ms` (animación de cifras). */
export function useContar(final: number, ms = 900, activo = true): number {
  const [v, setV] = useState(activo && !sinMovimiento() ? 0 : final)
  useEffect(() => {
    if (!activo || sinMovimiento()) {
      setV(final)
      return
    }
    let raf = 0
    const t0 = performance.now()
    const paso = (t: number) => {
      const x = Math.min(1, (t - t0) / ms)
      const suave = 1 - Math.pow(1 - x, 3)
      setV(final * suave)
      if (x < 1) raf = requestAnimationFrame(paso)
    }
    raf = requestAnimationFrame(paso)
    return () => cancelAnimationFrame(raf)
  }, [final, ms, activo])
  return v
}

/** Reloj de reproducción en segundos (para la entrevista grabada sin audio). */
export function useReloj(duracion: number, velocidad = 1) {
  const [t, setT] = useState(0)
  const [andando, setAndando] = useState(false)
  const ultimo = useRef<number | null>(null)

  useEffect(() => {
    if (!andando) {
      ultimo.current = null
      return
    }
    let raf = 0
    const paso = (ahora: number) => {
      const dt = ultimo.current == null ? 0 : (ahora - ultimo.current) / 1000
      ultimo.current = ahora
      setT((prev) => {
        const n = Math.min(duracion, prev + dt * velocidad)
        if (n >= duracion) setAndando(false)
        return n
      })
      raf = requestAnimationFrame(paso)
    }
    raf = requestAnimationFrame(paso)
    return () => cancelAnimationFrame(raf)
  }, [andando, duracion, velocidad])

  return {
    t,
    andando,
    terminado: t >= duracion,
    alternar: () => {
      if (t >= duracion) setT(0)
      setAndando((a) => !a)
    },
    saltarAlFinal: () => {
      setAndando(false)
      setT(duracion)
    },
    fijar: setT,
  }
}
