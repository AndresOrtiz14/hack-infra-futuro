import { useEffect, useId, useRef, useState } from 'react'
import { archivosDeLaLeccion, duracionLegible, type LeccionEnVideo } from '../../lib/lecciones'
import { sinMovimiento, useCapaModal, usePantallaAncha } from './capa'

const VELO = 'rgba(26,34,49,0.55)'
const BOTON = 'min-h-11 rounded-lg px-4 py-2 text-sm font-medium transition-colors duration-150'
const PRIMARIO = `${BOTON} bg-acento text-white shadow-sm hover:brightness-110 active:brightness-95`
const BORDEADO = `${BOTON} border border-linea bg-white text-tinta hover:border-grisclaro hover:bg-bgsoft disabled:opacity-40 disabled:hover:bg-white`

/**
 * LAS LECCIONES EN VIDEO, UNA DETRÁS DE OTRA, COMO LAS HISTORIAS.
 *
 * Arriba una rayita por lección (la que corre se llena mientras avanza el
 * video), el video de la pantalla de verdad y, debajo, qué se aprende en una
 * frase. No pasa sola a la siguiente: al terminar, el video se queda en su
 * último cuadro y el botón "Siguiente" espera. El que quiere volver a mirar
 * toca el video.
 *
 * En el teléfono va el video grabado en la forma de teléfono y ocupa la
 * pantalla entera; en el computador, el del computador en una tarjeta al
 * centro. Quien pidió menos movimiento en su sistema no recibe videos que
 * arrancan solos: arrancan con un toque.
 */
export function ReproductorDeLecciones({
  lecciones,
  inicial,
  alVer,
  alCerrar,
}: {
  lecciones: readonly LeccionEnVideo[]
  /** La lección con que abre. */
  inicial: number
  /** Terminó de mirar esa lección (o pasó a la siguiente habiéndola mirado). */
  alVer: (parte: string) => void
  alCerrar: () => void
}) {
  const ancha = usePantallaAncha()
  const formato = ancha ? 'computador' : 'celular'
  const [indice, setIndice] = useState(() => Math.min(Math.max(inicial, 0), lecciones.length - 1))
  const [avance, setAvance] = useState(0)
  const [duracion, setDuracion] = useState<number | null>(null)
  const [enPausa, setEnPausa] = useState(() => sinMovimiento())
  const [termino, setTermino] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const siguienteRef = useRef<HTMLButtonElement>(null)
  const tituloId = useId()
  const textoId = useId()

  const leccion = lecciones[indice]
  const esLaUltima = indice === lecciones.length - 1
  const { video, portada } = archivosDeLaLeccion(leccion.parte, formato)

  function ir(nuevo: number) {
    if (nuevo < 0 || nuevo >= lecciones.length) return
    setIndice(nuevo)
    setAvance(0)
    setDuracion(null)
    setTermino(false)
  }
  function siguiente() {
    // Pasar de largo cuenta como vista si ya iba por la mitad: quien la miró
    // entera y apretó "Siguiente" antes del último cuadro no la vuelve a encontrar pendiente.
    if (avance >= 0.5) alVer(leccion.parte)
    if (esLaUltima) alCerrar()
    else ir(indice + 1)
  }

  useCapaModal({
    activa: true,
    panel: panelRef,
    alEscape: alCerrar,
    alSiguiente: siguiente,
    alAnterior: () => ir(indice - 1),
  })

  useEffect(() => {
    siguienteRef.current?.focus({ preventScroll: true })
  }, [])

  // Cada lección arranca sola (salvo con menos movimiento pedido).
  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    v.currentTime = 0
    if (sinMovimiento()) {
      setEnPausa(true)
      return
    }
    v.play().then(
      () => setEnPausa(false),
      // El navegador puede no dejar que arranque solo: queda en pausa y se toca.
      () => setEnPausa(true),
    )
  }, [indice, formato])

  function alternar() {
    const v = videoRef.current
    if (!v) return
    if (termino) {
      v.currentTime = 0
      setTermino(false)
    }
    if (v.paused) void v.play().then(() => setEnPausa(false), () => setEnPausa(true))
    else {
      v.pause()
      setEnPausa(true)
    }
  }

  const barras = lecciones.map((l, i) => (
    <span key={l.parte} className="h-1 flex-1 overflow-hidden rounded-full bg-linea">
      <span
        className="block h-1 rounded-full bg-tinta"
        style={{ width: `${i < indice ? 100 : i === indice ? Math.round(avance * 100) : 0}%` }}
      />
    </span>
  ))

  const aviso = termino ? 'Ver de nuevo' : enPausa ? 'Tocar para ver' : null

  const pantallaDelVideo = (
    <button
      type="button"
      onClick={alternar}
      aria-label={termino ? 'Ver de nuevo' : enPausa ? 'Reproducir' : 'Pausar'}
      className={`relative block overflow-hidden rounded-xl border border-linea bg-bgsoft ${
        ancha ? 'aspect-[16/10] w-full' : 'mx-auto aspect-[9/16] h-full max-h-full'
      }`}
    >
      <video
        key={video}
        ref={videoRef}
        src={video}
        poster={portada}
        muted
        playsInline
        preload="metadata"
        aria-describedby={textoId}
        className="h-full w-full object-contain"
        onLoadedMetadata={(e) => setDuracion(e.currentTarget.duration)}
        onTimeUpdate={(e) => {
          const v = e.currentTarget
          if (v.duration > 0) setAvance(v.currentTime / v.duration)
        }}
        onEnded={() => {
          setAvance(1)
          setTermino(true)
          setEnPausa(true)
          alVer(leccion.parte)
          siguienteRef.current?.focus({ preventScroll: true })
        }}
      />
      {aviso !== null && (
        <span className="absolute bottom-3 left-3 rounded-full bg-tinta/80 px-3 py-1.5 text-[13px] font-medium text-white">
          {aviso}
        </span>
      )}
    </button>
  )

  const cabecera = (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm text-gris">
        Lección {indice + 1} de {lecciones.length}
        {duracion !== null && duracionLegible(duracion) !== '' && ` · ${duracionLegible(duracion)}`}
      </span>
      <button
        type="button"
        onClick={alCerrar}
        className="min-h-11 rounded-lg px-2 text-sm font-medium text-gris transition-colors hover:bg-bgsoft hover:text-tinta"
      >
        Cerrar
      </button>
    </div>
  )

  const botones = (
    <div className={`flex gap-2 ${ancha ? 'shrink-0' : ''}`}>
      <button
        type="button"
        onClick={() => ir(indice - 1)}
        disabled={indice === 0}
        className={`${BORDEADO} ${ancha ? '' : 'flex-1'}`}
      >
        Anterior
      </button>
      <button ref={siguienteRef} type="button" onClick={siguiente} className={`${PRIMARIO} ${ancha ? '' : 'flex-[2]'}`}>
        {esLaUltima ? 'Terminar' : 'Siguiente'}
      </button>
    </div>
  )

  const textos = (
    <div className="min-w-0">
      <h2 id={tituloId} className="text-xl font-semibold tracking-[-0.01em] text-tinta">
        {leccion.titulo}
      </h2>
      <p id={textoId} className="mt-1 text-[15px] leading-relaxed text-gris">
        {leccion.texto}
      </p>
    </div>
  )

  return (
    <>
      <div
        aria-hidden
        className="anim-velo fixed inset-0 z-[60]"
        style={{ background: VELO }}
        onMouseDown={(e) => e.preventDefault()}
      />
      {ancha ? (
        <div className="pointer-events-none fixed inset-0 z-[61] grid place-items-center p-4">
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={tituloId}
            className="anim-panel pointer-events-auto flex max-h-full w-full max-w-[52rem] flex-col gap-3 overflow-y-auto rounded-2xl border border-linea bg-white p-5 shadow-[0_16px_48px_rgba(26,34,49,.18)]"
          >
            <div className="flex gap-1.5" aria-hidden>
              {barras}
            </div>
            {cabecera}
            {pantallaDelVideo}
            <div className="flex items-end justify-between gap-6">
              {textos}
              {botones}
            </div>
          </div>
        </div>
      ) : (
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={tituloId}
          className="anim-panel fixed inset-0 z-[61] flex flex-col gap-3 bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3"
        >
          <div className="flex gap-1" aria-hidden>
            {barras}
          </div>
          {cabecera}
          <div className="min-h-0 flex-1">{pantallaDelVideo}</div>
          {textos}
          {botones}
        </div>
      )}
    </>
  )
}
