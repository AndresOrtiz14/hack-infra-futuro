import { useEffect, useRef, useState, type RefObject } from 'react'

const ENFOCABLES =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * UNA CAPA ENCIMA DE TODO EL SISTEMA: la bienvenida, el globo y el cierre.
 *
 * Mientras está puesta:
 *
 * - El resto de la aplicación queda `inert`: no se alcanza con Tab ni con el
 *   lector de pantalla. La capa se dibuja afuera de `#root`, así que no la toca.
 * - NINGUNA TECLA LLEGA A LAS PANTALLAS. El mostrador escucha el teclado en
 *   `window`: F2 cobra y F4 cambia boleta por factura. Con el recorrido encima
 *   del mostrador, un F2 a la pasada cobraría una venta de verdad. Se escucha
 *   en la fase de captura de `window`, que es la primera de todas, y se corta
 *   ahí. Solo Tab sigue su camino, y da la vuelta adentro de la capa.
 * - Esc, y las flechas si se pasan, hacen lo suyo.
 */
export function useCapaModal(opciones: {
  activa: boolean
  panel: RefObject<HTMLElement | null>
  alEscape: () => void
  alSiguiente?: () => void
  alAnterior?: () => void
}) {
  // Por ref: el que llama pasa funciones nuevas en cada dibujo, y rearmar la
  // escucha en cada uno perdería teclas.
  const actuales = useRef(opciones)
  actuales.current = opciones

  useEffect(() => {
    if (!opciones.activa) return
    const raiz = document.getElementById('root')
    const yaEstabaInerte = raiz?.hasAttribute('inert') ?? true
    raiz?.setAttribute('inert', '')
    const enfocadoAntes = document.activeElement instanceof HTMLElement ? document.activeElement : null

    function alTeclear(e: KeyboardEvent) {
      const { panel, alEscape, alSiguiente, alAnterior } = actuales.current
      if (e.key === 'Tab') {
        const caja = panel.current
        if (!caja) return
        const enfocables = Array.from(caja.querySelectorAll<HTMLElement>(ENFOCABLES)).filter(
          (el) => el.getClientRects().length > 0,
        )
        if (enfocables.length === 0) {
          e.preventDefault()
          return
        }
        const primero = enfocables[0]
        const ultimo = enfocables[enfocables.length - 1]
        const adentro = caja.contains(document.activeElement)
        if (e.shiftKey && (document.activeElement === primero || !adentro)) {
          e.preventDefault()
          ultimo.focus()
        } else if (!e.shiftKey && (document.activeElement === ultimo || !adentro)) {
          e.preventDefault()
          primero.focus()
        }
        return
      }
      // Todo lo demás se corta acá: ni el mostrador ni el menú se enteran.
      // Enter y Espacio igual aprietan el botón del globo que tiene el foco:
      // eso es lo que hace el navegador solo, y no depende de que la tecla siga.
      e.stopPropagation()
      if (e.key === 'Escape') {
        e.preventDefault()
        alEscape()
      } else if (e.key === 'ArrowRight' && alSiguiente) {
        e.preventDefault()
        alSiguiente()
      } else if (e.key === 'ArrowLeft' && alAnterior) {
        e.preventDefault()
        alAnterior()
      } else if (e.key === 'F2' || e.key === 'F4') {
        e.preventDefault()
      }
    }

    window.addEventListener('keydown', alTeclear, true)
    return () => {
      window.removeEventListener('keydown', alTeclear, true)
      if (!yaEstabaInerte) raiz?.removeAttribute('inert')
      if (enfocadoAntes?.isConnected) enfocadoAntes.focus({ preventScroll: true })
    }
  }, [opciones.activa])
}

/** ¿Pantalla de computador (desde `lg`)? Abajo de eso el menú es un cajón y el globo, una hoja. */
const ANCHO_LG = '(min-width: 64rem)'

export function usePantallaAncha(): boolean {
  const [ancha, setAncha] = useState(() => window.matchMedia?.(ANCHO_LG).matches ?? true)
  useEffect(() => {
    const consulta = window.matchMedia?.(ANCHO_LG)
    if (!consulta) return
    const alCambiar = () => setAncha(consulta.matches)
    consulta.addEventListener('change', alCambiar)
    return () => consulta.removeEventListener('change', alCambiar)
  }, [])
  return ancha
}

export function esPantallaAncha(): boolean {
  return window.matchMedia?.(ANCHO_LG).matches ?? true
}

/** Quien pidió menos movimiento en su sistema no quiere que la pantalla se deslice sola. */
export function sinMovimiento(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}
