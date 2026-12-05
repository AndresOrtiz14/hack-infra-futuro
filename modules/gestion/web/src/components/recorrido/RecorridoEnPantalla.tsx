import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { huecoDe, ladoDeLaHoja, lugarDelGlobo, type Medida, type PasoVisible, type Rect } from '../../lib/recorrido'
import { sinMovimiento, useCapaModal, usePantallaAncha } from './capa'

const ATRIBUTO = 'data-recorrido'
/** El velo: la tinta del sistema, a media luz. */
const VELO = 'rgba(26,34,49,0.55)'

const BOTON = 'min-h-11 rounded-lg px-4 py-2 text-sm font-medium transition-colors duration-150'
const PRIMARIO = `${BOTON} bg-acento text-white shadow-sm hover:brightness-110 active:brightness-95`
const BORDEADO = `${BOTON} border border-linea bg-white text-tinta hover:border-grisclaro hover:bg-bgsoft disabled:cursor-not-allowed disabled:bg-bgsoft disabled:text-grisclaro disabled:hover:border-linea`

/** Las piezas con esas anclas que de verdad se ven: la tabla de escritorio y la lista del celular son dos. */
function piezasVisibles(anclas: readonly string[]): HTMLElement[] {
  const piezas: HTMLElement[] = []
  for (const ancla of anclas) {
    for (const el of document.querySelectorAll<HTMLElement>(`[${ATRIBUTO}="${CSS.escape(ancla)}"]`)) {
      if (el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden') piezas.push(el)
    }
  }
  return piezas
}

const pantallaDeAhora = (): Medida => ({ ancho: window.innerWidth, alto: window.innerHeight })

const mismoRect = (a: Rect | null, b: Rect | null) =>
  a === b || (a !== null && b !== null && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height)

/**
 * EL RECORRIDO ENCIMA DE LA PANTALLA: el velo con su agujero y el globo.
 *
 * El agujero es una caja transparente con una sombra enorme alrededor: la
 * sombra es el velo, y lo de adentro se ve tal cual. Debajo, una capa invisible
 * frena los toques, así que lo iluminado se mira y no se aprieta.
 *
 * Lo iluminado se busca por su `data-recorrido`, cuadro a cuadro, mientras la
 * pantalla baja y los datos llegan. Si no aparece a tiempo (la caja está
 * cerrada, la cuenta está vacía), el globo se pone al centro y el recorrido
 * sigue. Si aparece después, el globo va hacia él.
 */
export function RecorridoEnPantalla({
  clave,
  esperaMaxima,
  paso,
  etiqueta,
  avance,
  esPrimero,
  esUltimo,
  alSiguiente,
  alAtras,
  alSaltar,
  alCerrar,
}: {
  /** Distinta en cada paso: de ella cuelga la búsqueda. */
  clave: string
  /** Cuánto esperar lo iluminado antes de ir al centro, en milisegundos. */
  esperaMaxima: number
  paso: PasoVisible
  etiqueta: { parte: string; paso: string }
  avance: number
  esPrimero: boolean
  esUltimo: boolean
  alSiguiente: () => void
  alAtras: () => void
  alSaltar: () => void
  alCerrar: () => void
}) {
  const ancha = usePantallaAncha()
  const panelRef = useRef<HTMLDivElement>(null)
  const primarioRef = useRef<HTMLButtonElement>(null)
  const tituloId = useId()
  const textoId = useId()
  const [hueco, setHueco] = useState<Rect | null>(null)
  const [buscando, setBuscando] = useState(paso.ancla !== null)
  const [pantalla, setPantalla] = useState<Medida>(pantallaDeAhora)
  const [globo, setGlobo] = useState<Medida | null>(null)

  useCapaModal({
    activa: true,
    panel: panelRef,
    alEscape: alCerrar,
    alSiguiente,
    alAnterior: esPrimero ? undefined : alAtras,
  })

  // La espera se toma al empezar cada paso: si la pantalla termina de cambiar
  // a la mitad, la búsqueda no vuelve a empezar.
  const espera = useRef(esperaMaxima)
  espera.current = esperaMaxima
  const anclas = paso.ancla === null ? '' : [paso.ancla, ...paso.tambien].join(' ')
  // Antes de pintar: así el texto nuevo nunca se ve un cuadro al lado de lo
  // que iluminaba el paso anterior.
  useLayoutEffect(() => {
    const nombres = anclas === '' ? [] : anclas.split(' ')
    let vivo = true
    let llevado = false
    let busqueda = 0
    let pendiente = 0
    const limite = performance.now() + espera.current

    function medir(): Rect | null {
      const ahora = pantallaDeAhora()
      setPantalla((p) => (p.ancho === ahora.ancho && p.alto === ahora.alto ? p : ahora))
      const piezas = piezasVisibles(nombres)
      // A LA VISTA ANTES DE MEDIR, una sola vez por paso. Al centro, salvo lo
      // que es más alto que media pantalla (una lista): ahí, desde arriba.
      if (piezas.length > 0 && !llevado) {
        llevado = true
        const alta = piezas[0].getBoundingClientRect().height > ahora.alto * 0.6
        piezas[0].scrollIntoView({
          block: alta ? 'start' : 'center',
          inline: 'nearest',
          behavior: sinMovimiento() ? 'auto' : 'smooth',
        })
      }
      const nuevo = huecoDe(
        piezas.map((p) => p.getBoundingClientRect()),
        ahora,
      )
      setHueco((viejo) => (mismoRect(viejo, nuevo) ? viejo : nuevo))
      if (nuevo !== null) setBuscando(false)
      return nuevo
    }

    function buscar() {
      if (!vivo) return
      if (medir() !== null) return
      if (performance.now() < limite) busqueda = requestAnimationFrame(buscar)
      else setBuscando(false)
    }

    // Después de encontrado se vuelve a medir cuando algo se mueve: la
    // ventana, un scroll, el cajón del menú que termina de entrar, los datos
    // que llegan y empujan todo hacia abajo. Una vez por cuadro, como mucho.
    function alCuadro() {
      pendiente = 0
      if (vivo) medir()
    }
    function pedirMedida() {
      if (pendiente === 0) pendiente = requestAnimationFrame(alCuadro)
    }

    if (nombres.length === 0) {
      // Un paso sin ancla va al centro desde el primer cuadro: no hay nada que esperar.
      setHueco(null)
      setBuscando(false)
    } else if (medir() === null) {
      // En la misma pantalla casi siempre ya está, y se ilumina sin esperar un
      // cuadro. Si no, se busca mientras la pantalla baja y los datos llegan.
      setBuscando(true)
      busqueda = requestAnimationFrame(buscar)
    }
    window.addEventListener('resize', pedirMedida)
    window.addEventListener('scroll', pedirMedida, true)
    document.addEventListener('transitionend', pedirMedida, true)
    const raiz = document.getElementById('root')
    const observador = raiz !== null && typeof MutationObserver !== 'undefined' ? new MutationObserver(pedirMedida) : null
    if (raiz !== null) observador?.observe(raiz, { subtree: true, childList: true, attributes: true, characterData: true })
    return () => {
      vivo = false
      cancelAnimationFrame(busqueda)
      cancelAnimationFrame(pendiente)
      window.removeEventListener('resize', pedirMedida)
      window.removeEventListener('scroll', pedirMedida, true)
      document.removeEventListener('transitionend', pedirMedida, true)
      observador?.disconnect()
    }
  }, [clave, anclas])

  // El tamaño del globo, para saber dónde cabe. Cambia con el texto de cada
  // paso, con la letra grande y al pasar de computador a hoja de teléfono. Se
  // mide antes de pintar cada paso, y después cada vez que cambie.
  useLayoutEffect(() => {
    const caja = panelRef.current
    if (caja === null) return
    const medirGlobo = () => {
      const { width, height } = caja.getBoundingClientRect()
      setGlobo((g) => (g !== null && g.ancho === width && g.alto === height ? g : { ancho: width, alto: height }))
    }
    medirGlobo()
    if (typeof ResizeObserver === 'undefined') return
    const observador = new ResizeObserver(medirGlobo)
    observador.observe(caja)
    return () => observador.disconnect()
  }, [clave, ancha])

  const listo = !buscando && globo !== null
  // El foco va al botón de seguir en cada paso: Enter avanza, y el lector de
  // pantalla lee el globo nuevo.
  useEffect(() => {
    if (listo) primarioRef.current?.focus({ preventScroll: true })
  }, [clave, listo])

  const medida = globo ?? { ancho: 380, alto: 240 }
  const lugar = lugarDelGlobo(hueco, medida, pantalla)
  const hoja = ladoDeLaHoja(hueco, medida.alto, pantalla.alto)

  return (
    <>
      <div
        aria-hidden
        className="fixed inset-0 z-[60]"
        onMouseDown={(e) => {
          e.preventDefault()
          primarioRef.current?.focus({ preventScroll: true })
        }}
      />
      {hueco !== null ? (
        <div
          aria-hidden
          className="pointer-events-none fixed z-[60] rounded-xl outline-2 outline-white transition-[top,left,width,height] duration-200 ease-out"
          style={{
            top: hueco.top,
            left: hueco.left,
            width: hueco.width,
            height: hueco.height,
            boxShadow: `0 0 0 9999px ${VELO}`,
          }}
        />
      ) : (
        <div aria-hidden className="anim-velo pointer-events-none fixed inset-0 z-[60]" style={{ background: VELO }} />
      )}

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        aria-describedby={textoId}
        className={
          ancha
            ? 'fixed z-[61] w-[min(380px,calc(100vw-24px))] rounded-2xl border border-linea bg-white shadow-[0_16px_48px_rgba(26,34,49,.18)]'
            : `fixed inset-x-0 z-[61] border-linea bg-white shadow-[0_0_32px_rgba(26,34,49,.18)] ${
                hoja === 'arriba' ? 'top-0 rounded-b-2xl border-b' : 'bottom-0 rounded-t-2xl border-t'
              }`
        }
        style={{
          ...(ancha ? { top: lugar.top, left: lugar.left } : {}),
          visibility: listo ? 'visible' : 'hidden',
        }}
      >
        {/* Cuánto va del recorrido entero: una línea fina del color del negocio. */}
        <div className={`h-1 overflow-hidden bg-bgsoft ${ancha || hoja === 'abajo' ? 'rounded-t-2xl' : ''}`}>
          <div className="h-full bg-acento transition-[width] duration-200" style={{ width: `${avance}%` }} />
        </div>
        <div className={`px-5 pt-4 ${ancha ? 'pb-5' : 'pb-[max(1.25rem,env(safe-area-inset-bottom))]'}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs text-gris">
            <span>{etiqueta.parte}</span>
            <span className="tabular-nums">{etiqueta.paso}</span>
          </div>
          <h2 id={tituloId} className="mt-2 text-lg font-semibold leading-snug tracking-[-0.01em] text-tinta">
            {paso.titulo}
          </h2>
          <p id={textoId} className="mt-1.5 text-base leading-relaxed text-gris">
            {paso.texto}
          </p>
          {/* Lo que cambió, dicho sin interrumpir: el foco se queda en el mismo
              botón de un paso al otro, y sin esto el lector no lo notaría. */}
          <p className="sr-only" aria-live="polite">
            {listo ? `${etiqueta.parte}. ${etiqueta.paso}. ${paso.titulo}.` : ''}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={alSaltar}
              className="min-h-11 rounded-lg px-2 text-sm text-gris underline-offset-2 transition-colors hover:text-tinta hover:underline"
            >
              Saltar el tutorial
            </button>
            <div className="ml-auto flex gap-2">
              <button type="button" onClick={alAtras} disabled={esPrimero} className={BORDEADO}>
                Atrás
              </button>
              <button ref={primarioRef} type="button" onClick={alSiguiente} className={PRIMARIO}>
                {esUltimo ? 'Terminar' : 'Siguiente'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
