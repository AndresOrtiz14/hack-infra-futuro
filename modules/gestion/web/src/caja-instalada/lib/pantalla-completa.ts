import { useCallback, useEffect, useState } from 'react'
import { programaDeLaCaja } from '../../lib/programa-de-la-caja'
import { hayUnCuadroAbierto } from './teclas'

/**
 * LA CAJA EN PANTALLA COMPLETA (pedido del 04-11-2026): un botón arriba para
 * entrar y salir, F11 en el programa, y Esc para salir.
 *
 * En el programa descargable es la pantalla completa de la ventana, la misma de
 * F11, que tapa también la barra de tareas. En el navegador, o en un programa
 * bajado antes de esto, es la del navegador.
 *
 * ESC SALE SOLO SI NO TIENE OTRA COSA QUE HACER. En la caja Esc ya sirve: en
 * Cobrar vuelve a la venta, en el buscador borra lo escrito y en Stock vuelve a
 * buscar. Si además sacara de la pantalla completa, el cajero perdería la
 * pantalla cada vez que se arrepiente de un cobro. Por eso primero hace lo de
 * siempre y, cuando ya no queda nada que cerrar ni borrar, sale.
 */

export interface ContextoDelEsc {
  /** Un cuadro encima: cobrar, el descuento, la clave del administrador. */
  hayUnCuadro: boolean
  /** El foco en un campo con algo escrito: Esc lo borra. */
  enCampoConTexto: boolean
  /** El foco dentro de un formulario, como los de Stock: Esc vuelve. */
  enFormulario: boolean
}

export function escSaleDePantallaCompleta(c: ContextoDelEsc): boolean {
  return !c.hayUnCuadro && !c.enCampoConTexto && !c.enFormulario
}

const CAMPOS_DE_TEXTO = new Set(['', 'text', 'search', 'number', 'tel', 'email', 'password'])

/** Lo que importa para decidir, leído de dónde estaba el foco al apretar Esc. */
export function contextoDelEsc(
  objetivo: EventTarget | null,
  documento: Pick<Document, 'querySelector'> = document,
): ContextoDelEsc {
  const el = objetivo as (Partial<HTMLInputElement> & { closest?: (s: string) => Element | null }) | null
  const etiqueta = el?.tagName?.toUpperCase()
  const esCampo =
    etiqueta === 'TEXTAREA' || (etiqueta === 'INPUT' && CAMPOS_DE_TEXTO.has((el?.type ?? '').toLowerCase()))
  return {
    hayUnCuadro: hayUnCuadroAbierto(documento),
    enCampoConTexto: esCampo && typeof el?.value === 'string' && el.value !== '',
    enFormulario: typeof el?.closest === 'function' && el.closest('form') !== null,
  }
}

/**
 * En el navegador, Esc es del navegador: sale de la pantalla completa antes de
 * que la caja se entere. Donde se puede (Chrome, Edge), se le pide la tecla para
 * que mande la regla de arriba; ahí, mantenerla apretada sigue sacando, como
 * avisa el propio navegador.
 */
function pedirElEsc(): void {
  const teclado = (navigator as Navigator & { keyboard?: { lock?: (teclas: string[]) => Promise<void> } }).keyboard
  void teclado?.lock?.(['Escape']).catch(() => {})
}

export interface PantallaCompleta {
  /** Si en este equipo se puede: en el iPhone, por ejemplo, el navegador no deja. */
  disponible: boolean
  activa: boolean
  /** Si es la del programa, que también se pone con F11. */
  delPrograma: boolean
  alternar: () => void
}

export function usePantallaCompleta(): PantallaCompleta {
  const programa = programaDeLaCaja()?.pantallaCompleta ?? null
  const [activa, setActiva] = useState(false)

  useEffect(() => {
    if (programa) {
      void programa.esta().then(setActiva, () => {})
      return programa.alCambiar(setActiva)
    }
    const leer = () => setActiva(document.fullscreenElement != null)
    leer()
    document.addEventListener('fullscreenchange', leer)
    return () => document.removeEventListener('fullscreenchange', leer)
  }, [programa])

  const poner = useCallback(
    (si: boolean) => {
      if (programa) {
        void programa.poner(si).catch(() => {})
      } else if (si) {
        void document.documentElement.requestFullscreen?.().then(pedirElEsc, () => {})
      } else if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {})
      }
    },
    [programa],
  )

  // Esc, antes que nadie (en la captura), pero solo para decidir: si la caja tiene algo que
  // hacer con la tecla, se la deja pasar sin tocarla.
  useEffect(() => {
    if (!activa) return
    const alApretar = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !escSaleDePantallaCompleta(contextoDelEsc(e.target))) return
      e.preventDefault()
      e.stopPropagation()
      poner(false)
    }
    window.addEventListener('keydown', alApretar, true)
    return () => window.removeEventListener('keydown', alApretar, true)
  }, [activa, poner])

  const disponible = programa !== null || (typeof document !== 'undefined' && document.fullscreenEnabled === true)
  return { disponible, activa, delPrograma: programa !== null, alternar: () => poner(!activa) }
}
