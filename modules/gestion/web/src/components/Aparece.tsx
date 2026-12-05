import { useEffect, useRef, useState, type ReactNode } from 'react'

/**
 * LAS TRES PIEZAS DEL MOVIMIENTO DE LA VITRINA.
 *
 * `useALaVista` sabe cuándo algo entró en pantalla. `Aparece` lo usa para
 * revelar una sección al scrollear. `Contador` para que un número cuente hasta
 * su valor. Las clases y las curvas viven en `index.css`, junto al resto del
 * sistema de movimiento: acá solo se decide CUÁNDO, no CÓMO.
 */

/** Si la persona pidió menos movimiento, se le hace caso en todo. */
function prefiereQuietud(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

/**
 * `true` desde que el elemento asomó en pantalla.
 *
 * `unaVez` por defecto: lo que ya se reveló no se vuelve a esconder. Volver a
 * animar lo mismo cada vez que se scrollea de vuelta convierte el efecto en un
 * tic, y a la segunda pasada la persona ya no está mirando la entrada, está
 * buscando el precio.
 */
export function useALaVista<T extends HTMLElement>(unaVez = true) {
  const ref = useRef<T>(null)
  const [visto, setVisto] = useState(false)
  // Lo mismo que mira el CSS con `prefers-reduced-motion`, devuelto acá para lo
  // que no se arregla con una regla de estilo: la vuelta sola de los rubros, un
  // contador, cualquier cosa que se mueva porque pasa el tiempo y no porque la
  // persona hizo algo.
  const [quieto, setQuieto] = useState(false)

  useEffect(() => {
    const elemento = ref.current
    if (elemento === null) return
    if (prefiereQuietud()) {
      setQuieto(true)
      setVisto(true)
      return
    }
    const observador = new IntersectionObserver(
      ([entrada]) => {
        if (entrada.isIntersecting) {
          setVisto(true)
          if (unaVez) observador.disconnect()
        } else if (!unaVez) {
          setVisto(false)
        }
      },
      // Se dispara un poco ANTES de que el elemento entre del todo: si la
      // animación arranca recién cuando ya está a la vista, la persona ve el
      // hueco vacío un instante y después el relleno llegando tarde.
      { threshold: 0.15, rootMargin: '0px 0px -8% 0px' },
    )
    observador.observe(elemento)
    return () => observador.disconnect()
  }, [unaVez])

  return { ref, visto, quieto }
}

/**
 * Revela a sus hijos cuando entran en pantalla, con un retraso opcional para
 * escalonar tarjetas hermanas. El tope razonable de retraso es ~400ms: más que
 * eso y la última tarjeta parece rota, no escalonada.
 */
export function Aparece({
  children,
  retraso = 0,
  className = '',
}: {
  children: ReactNode
  retraso?: number
  className?: string
}) {
  const { ref, visto } = useALaVista<HTMLDivElement>()
  return (
    <div
      ref={ref}
      className={`revelar ${visto ? 'a-la-vista' : ''} ${className}`}
      style={retraso > 0 ? { transitionDelay: `${retraso}ms` } : undefined}
    >
      {children}
    </div>
  )
}

/**
 * Un número que cuenta hasta su valor cuando entra en pantalla.
 *
 * NO arranca de cero: un precio que parte en $0 se lee un instante como
 * "gratis" y después como mentira. Parte del 40% del valor, que se percibe
 * como un ajuste y no como una promesa.
 */
export function Contador({
  hasta,
  formatear,
  duracion = 700,
}: {
  hasta: number
  formatear: (n: number) => string
  duracion?: number
}) {
  const { ref, visto } = useALaVista<HTMLSpanElement>()
  const [valor, setValor] = useState(() => Math.round((hasta * 0.4) / 10) * 10)

  useEffect(() => {
    if (!visto) return
    if (prefiereQuietud()) {
      setValor(hasta)
      return
    }
    const desde = Math.round((hasta * 0.4) / 10) * 10
    const arranque = performance.now()
    let vivo = true
    const paso = (ahora: number) => {
      if (!vivo) return
      const t = Math.min(1, (ahora - arranque) / duracion)
      // La misma familia de curva que el CSS: rápida al salir, suave al llegar.
      const suavizado = 1 - Math.pow(1 - t, 3)
      setValor(Math.round((desde + (hasta - desde) * suavizado) / 10) * 10)
      if (t < 1) requestAnimationFrame(paso)
    }
    requestAnimationFrame(paso)
    return () => {
      vivo = false
    }
  }, [visto, hasta, duracion])

  return <span ref={ref}>{formatear(valor)}</span>
}
