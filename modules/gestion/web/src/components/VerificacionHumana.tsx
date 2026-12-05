import { useEffect, useRef } from 'react'
import { SCRIPT_DE_TURNSTILE } from '../lib/verificacion-humana'

/** Lo que usamos del script de Turnstile, que se cuelga de `window`. */
interface Turnstile {
  render: (
    donde: HTMLElement,
    opciones: {
      sitekey: string
      callback: (respuesta: string) => void
      'expired-callback': () => void
      'error-callback': () => void
      language: string
    },
  ) => string
  reset: (widgetId: string) => void
  remove: (widgetId: string) => void
}

declare global {
  interface Window {
    turnstile?: Turnstile
  }
}

/** El script se baja una sola vez por página, aunque la casilla se dibuje varias. */
let cargando: Promise<Turnstile> | null = null
function cargarTurnstile(): Promise<Turnstile> {
  if (window.turnstile !== undefined) return Promise.resolve(window.turnstile)
  cargando ??= new Promise<Turnstile>((listo, fallo) => {
    const script = document.createElement('script')
    script.src = SCRIPT_DE_TURNSTILE
    script.async = true
    script.onload = () => (window.turnstile ? listo(window.turnstile) : fallo(new Error('sin turnstile')))
    script.onerror = () => {
      cargando = null
      fallo(new Error('sin turnstile'))
    }
    document.head.appendChild(script)
  })
  return cargando
}

/**
 * LA CASILLA DE CLOUDFLARE ANTES DE CREAR EL NEGOCIO (#141 de la lista del 29-11).
 *
 * Avisa la respuesta con `alResponder`, y `null` cuando vence o falla: la
 * respuesta dura unos minutos y sirve una sola vez. Cada vez que `intento`
 * cambia se vuelve a dibujar, porque un alta que falló ya gastó la anterior.
 *
 * Solo se monta si hay clave del sitio (`lib/verificacion-humana`).
 */
export function VerificacionHumana({
  clave,
  intento,
  alResponder,
}: {
  clave: string
  intento: number
  alResponder: (respuesta: string | null) => void
}) {
  const caja = useRef<HTMLDivElement>(null)
  const alResponderRef = useRef(alResponder)
  alResponderRef.current = alResponder

  useEffect(() => {
    let widgetId: string | null = null
    let vigente = true
    alResponderRef.current(null)
    void cargarTurnstile()
      .then((turnstile) => {
        if (!vigente || caja.current === null) return
        widgetId = turnstile.render(caja.current, {
          sitekey: clave,
          callback: (respuesta) => alResponderRef.current(respuesta),
          'expired-callback': () => alResponderRef.current(null),
          'error-callback': () => alResponderRef.current(null),
          language: 'es',
        })
      })
      .catch(() => {
        // Sin el script la casilla no aparece y el botón queda esperando: el
        // texto de abajo dice qué hacer.
      })
    return () => {
      vigente = false
      if (widgetId !== null) window.turnstile?.remove(widgetId)
    }
  }, [clave, intento])

  return (
    <div className="mt-5">
      <div ref={caja} />
      <p className="mt-1 text-xs text-grisclaro">
        Marca la casilla para crear tu negocio. Si no aparece, recarga la página.
      </p>
    </div>
  )
}
