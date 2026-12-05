import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react'
import { useCapaModal, usePantallaAncha } from './capa'

const VELO = 'rgba(26,34,49,0.55)'
const BOTON = 'min-h-11 rounded-lg px-4 py-2 text-sm font-medium transition-colors duration-150'
const PRIMARIO = `${BOTON} bg-acento text-white shadow-sm hover:brightness-110 active:brightness-95`
const BORDEADO = `${BOTON} border border-linea bg-white text-tinta hover:border-grisclaro hover:bg-bgsoft`

/**
 * La tarjeta del recorrido sin nada iluminado: al centro en el computador, y
 * en el teléfono una hoja pegada abajo, donde llega el pulgar.
 */
function Hoja({
  panelRef,
  tituloId,
  textoId,
  ancha: masAncha = false,
  children,
}: {
  panelRef: RefObject<HTMLDivElement | null>
  tituloId: string
  textoId: string
  /** La de los dos caminos lleva dos filas con foto: en `max-w-md` se apretaban. */
  ancha?: boolean
  children: ReactNode
}) {
  const ancha = usePantallaAncha()
  return (
    <>
      <div
        aria-hidden
        className="anim-velo fixed inset-0 z-[60]"
        style={{ background: VELO }}
        onMouseDown={(e) => e.preventDefault()}
      />
      <div
        className={
          ancha
            ? 'pointer-events-none fixed inset-0 z-[61] grid place-items-center p-4'
            : 'fixed inset-x-0 bottom-0 z-[61]'
        }
      >
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={tituloId}
          aria-describedby={textoId}
          className={
            ancha
              ? `anim-panel pointer-events-auto w-full ${masAncha ? 'max-w-xl' : 'max-w-md'} rounded-2xl border border-linea bg-white p-6 shadow-[0_16px_48px_rgba(26,34,49,.18)]`
              : 'anim-panel rounded-t-2xl border-t border-linea bg-white px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-5 shadow-[0_0_32px_rgba(26,34,49,.18)]'
          }
        >
          {children}
        </div>
      </div>
    </>
  )
}

/**
 * Una foto chica de la pantalla de verdad, con lo que va a pasar dibujado
 * encima. En el celular, la del celular (parada): la del computador, en ese
 * tamaño, era una franja que no se entendía.
 */
function Miniatura({ tipo }: { tipo: 'pantalla' | 'videos' }) {
  const ancha = usePantallaAncha()
  const formato = ancha ? 'computador' : 'celular'
  const portada = tipo === 'pantalla' ? `/aprende/vender-${formato}.webp` : `/aprende/mapa-${formato}.webp`
  return (
    <span
      className={`relative block shrink-0 overflow-hidden rounded-lg border border-linea bg-bgsoft ${
        ancha ? 'h-[4.5rem] w-28' : 'h-24 w-[3.375rem]'
      }`}
    >
      <img src={portada} alt="" className="h-full w-full object-cover object-left-top" loading="lazy" />
      {tipo === 'pantalla' ? (
        // La linterna en chico: todo oscuro menos el buscador.
        <span
          aria-hidden
          className={`absolute rounded-sm outline outline-1 outline-white ${
            ancha ? 'left-[19%] top-[12%] h-[9%] w-[47%]' : 'left-[4%] top-[23%] h-[9%] w-[92%]'
          }`}
          // Más claro que el velo de verdad: en una foto tan chica, el oscuro tapaba la pantalla.
          style={{ boxShadow: '0 0 0 999px rgba(26,34,49,0.32)' }}
        />
      ) : (
        <span aria-hidden className="absolute inset-0 grid place-items-center">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-tinta/80">
            <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden>
              <path d="M4 2.5v9l7.5-4.5z" fill="#fff" />
            </svg>
          </span>
        </span>
      )}
    </span>
  )
}

function Camino({
  tipo,
  titulo,
  detalle,
  alElegir,
  botonRef,
}: {
  tipo: 'pantalla' | 'videos'
  titulo: string
  detalle: string
  alElegir: () => void
  botonRef?: RefObject<HTMLButtonElement | null>
}) {
  return (
    <button
      ref={botonRef}
      type="button"
      onClick={alElegir}
      className="flex w-full items-center gap-4 rounded-xl border border-linea bg-white p-3 text-left transition-colors duration-150 hover:border-acento hover:bg-bgsoft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento"
    >
      <Miniatura tipo={tipo} />
      <span className="min-w-0">
        <span className="block text-base font-semibold text-tinta">{titulo}</span>
        <span className="mt-0.5 block text-[15px] leading-snug text-gris">{detalle}</span>
      </span>
    </button>
  )
}

/**
 * LOS DOS CAMINOS: "¿Cómo quieres aprender a usar HiGestio?".
 *
 * La primera vez que entra cada persona (y cuando toca "Aprende a usarlo" en el
 * menú) elige: la linterna sobre su propia pantalla, o los videos cortos. Los
 * dos enseñan lo mismo, en las mismas partes. La primera vez, "Ahora no" no la
 * vuelve a mostrar nunca: queda en el menú, y eso se dice acá mismo. No sale
 * sola en Vender, donde puede haber alguien atendiendo.
 */
export function ElegirComoAprender({
  primeraVez,
  negocio,
  pantalla,
  videos,
  alElegirPantalla,
  alElegirVideos,
  alCerrar,
}: {
  /** La bienvenida (con "Ahora no") o la ventana que abre el menú (con "Cerrar"). */
  primeraVez: boolean
  /** El nombre del negocio, o vacío si no se sabe. */
  negocio: string
  /** Qué dice el camino de la linterna: lo que dura, o dónde quedó. */
  pantalla: { titulo: string; detalle: string }
  /** Qué dice el de los videos. `null`: esta persona no tiene lecciones. */
  videos: { titulo: string; detalle: string } | null
  alElegirPantalla: () => void
  alElegirVideos: () => void
  alCerrar: () => void
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const primeroRef = useRef<HTMLButtonElement>(null)
  const tituloId = useId()
  const textoId = useId()
  useCapaModal({ activa: true, panel: panelRef, alEscape: alCerrar })
  useEffect(() => {
    primeroRef.current?.focus({ preventScroll: true })
  }, [])

  return (
    <Hoja panelRef={panelRef} tituloId={tituloId} textoId={textoId} ancha>
      {primeraVez && (
        <p className="mb-1 text-sm text-gris">
          {negocio !== '' ? (
            <>
              {/* Igual que en la cabecera: el nombre viene como se escribió al entrar. */}
              <span className="capitalize">{negocio}</span> ya está andando
            </>
          ) : (
            'Tu negocio ya está andando'
          )}
        </p>
      )}
      <h2 id={tituloId} className="text-xl font-semibold tracking-[-0.01em] text-tinta">
        ¿Cómo quieres aprender a usar HiGestio?
      </h2>
      <p id={textoId} className="mt-2 text-base leading-relaxed text-gris">
        {primeraVez
          ? 'Elige como te acomode. Los dos quedan en el menú para cuando quieras.'
          : 'Los dos enseñan lo mismo. Elige como te acomode.'}
      </p>
      <div className="mt-4 space-y-2">
        <Camino tipo="pantalla" {...pantalla} alElegir={alElegirPantalla} botonRef={primeroRef} />
        {videos !== null && <Camino tipo="videos" {...videos} alElegir={alElegirVideos} />}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-gris">{primeraVez ? 'Si lo saltas, queda en el menú.' : ''}</p>
        <button type="button" onClick={alCerrar} className={BORDEADO}>
          {primeraVez ? 'Ahora no' : 'Cerrar'}
        </button>
      </div>
    </Hoja>
  )
}

/** EL FINAL: corto, y con la puerta a lo que se viene a hacer. */
export function FinDelRecorrido({
  puedeVender,
  alCerrar,
  alIrAVender,
}: {
  puedeVender: boolean
  alCerrar: () => void
  alIrAVender: () => void
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const primarioRef = useRef<HTMLButtonElement>(null)
  const tituloId = useId()
  const textoId = useId()
  useCapaModal({ activa: true, panel: panelRef, alEscape: alCerrar })
  useEffect(() => {
    primarioRef.current?.focus({ preventScroll: true })
  }, [])

  return (
    <Hoja panelRef={panelRef} tituloId={tituloId} textoId={textoId}>
      <div className="-mx-6 -mt-6 mb-5 h-1 overflow-hidden rounded-t-2xl bg-acento max-lg:-mx-5 max-lg:-mt-5" aria-hidden />
      <h2 id={tituloId} className="text-xl font-semibold tracking-[-0.01em] text-tinta">
        Listo. Ya sabes usar lo principal.
      </h2>
      <p id={textoId} className="mt-2 text-base leading-relaxed text-gris">
        Si te olvidas de algo, el tutorial está en el menú.
      </p>
      <div className="mt-5 flex flex-col sm:flex-row">
        <button ref={primarioRef} type="button" onClick={puedeVender ? alIrAVender : alCerrar} className={PRIMARIO}>
          {puedeVender ? 'Ir a vender' : 'Cerrar'}
        </button>
      </div>
    </Hoja>
  )
}
