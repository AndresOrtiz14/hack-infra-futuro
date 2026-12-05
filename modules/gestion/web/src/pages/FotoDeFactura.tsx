import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { deQuienEsElQr, mandarFotoDeFactura } from '../api/fotos-de-facturas'
import { buscarHoja, cuantoSeMovio, listaParaSacar, type Esquinas, type Gris } from '../lib/escaner-de-hoja'
import { cuadroChico, imagenDelArchivo, prepararFoto, type FotoLista } from '../lib/foto-de-la-hoja'

/**
 * LA FOTO DE LA FACTURA, DESDE EL CELULAR.
 *
 * Se llega escaneando el QR que el negocio tiene pegado junto a la caja. No
 * pide cuenta: cualquiera del equipo saca la foto cuando llega el camión, y la
 * factura aparece en Compras, en el computador, para que alguien la revise.
 *
 * Como el escáner de Notas: el marco encuentra la hoja y, cuando está quieta y
 * entera, la saca sola. El botón sigue ahí para sacarla a mano. Antes de mandar
 * se revisa en el teléfono que no haya salido movida ni oscura: una foto mala
 * mandada a leer es plata perdida.
 */

type Paso =
  | { tipo: 'cargando' }
  | { tipo: 'no_sirve'; mensaje: string }
  | { tipo: 'camara' }
  | { tipo: 'preparando' }
  | { tipo: 'revisar'; foto: FotoLista }
  | { tipo: 'enviando'; foto: FotoLista }
  | { tipo: 'enviada' }

/** Cuadros seguidos con la hoja quieta antes de sacarla sola: menos de un segundo. */
const CUADROS_QUIETA = 6
const CADA_MS = 150
/**
 * Cuánto puede cambiar un cuadro chico del siguiente y seguir contando como
 * quieto (promedio de 0 a 255). Con 6 el pulso de la mano en el aire ya
 * reiniciaba la cuenta y la foto no salía nunca.
 */
const MOVIMIENTO_TOLERADO = 10

export function FotoDeFactura() {
  const { llave = '' } = useParams<{ llave: string }>()
  const [negocio, setNegocio] = useState('')
  const [paso, setPaso] = useState<Paso>({ tipo: 'cargando' })
  const [error, setError] = useState<string | null>(null)
  const archivoRef = useRef<HTMLInputElement>(null)
  /** Sin `capture`: con él, el celular abre la cámara en vez de la galería. */
  const galeriaRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    deQuienEsElQr(llave)
      .then((r) => {
        setNegocio(r.negocio)
        setPaso(
          r.encendido
            ? { tipo: 'camara' }
            : { tipo: 'no_sirve', mensaje: 'La lectura de facturas por foto todavía no está encendida en este negocio.' },
        )
      })
      .catch((e: unknown) => setPaso({ tipo: 'no_sirve', mensaje: e instanceof Error ? e.message : 'Este QR no sirve.' }))
  }, [llave])

  const tomar = useCallback(async (fuente: CanvasImageSource, ancho: number, alto: number) => {
    setPaso({ tipo: 'preparando' })
    setError(null)
    try {
      setPaso({ tipo: 'revisar', foto: await prepararFoto(fuente, ancho, alto) })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo preparar la foto')
      setPaso({ tipo: 'camara' })
    }
  }, [])

  async function desdeArchivo(lista: FileList | null) {
    const archivo = lista?.[0]
    if (archivoRef.current !== null) archivoRef.current.value = ''
    if (galeriaRef.current !== null) galeriaRef.current.value = ''
    if (archivo === undefined) return
    try {
      const { fuente, ancho, alto } = await imagenDelArchivo(archivo)
      await tomar(fuente, ancho, alto)
    } catch {
      setError('No se pudo abrir esa imagen. Prueba sacando la foto de nuevo.')
    }
  }

  function otra(foto?: FotoLista) {
    if (foto !== undefined) URL.revokeObjectURL(foto.vistaPrevia)
    setError(null)
    setPaso({ tipo: 'camara' })
  }

  async function enviar(foto: FotoLista) {
    setPaso({ tipo: 'enviando', foto })
    setError(null)
    try {
      await mandarFotoDeFactura(llave, { entera: foto.entera, arriba: foto.arriba, abajo: foto.abajo })
      URL.revokeObjectURL(foto.vistaPrevia)
      setPaso({ tipo: 'enviada' })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo mandar')
      setPaso({ tipo: 'revisar', foto })
    }
  }

  const entradaDeArchivo = (
    <input
      ref={archivoRef}
      type="file"
      accept="image/*"
      capture="environment"
      className="hidden"
      aria-label="Foto de la factura"
      onChange={(e) => void desdeArchivo(e.target.files)}
    />
  )
  const entradaDeGaleria = (
    <input
      ref={galeriaRef}
      type="file"
      accept="image/*"
      className="hidden"
      aria-label="Foto de la factura desde la galería"
      onChange={(e) => void desdeArchivo(e.target.files)}
    />
  )

  if (paso.tipo === 'camara' || paso.tipo === 'preparando') {
    return (
      <>
        {entradaDeArchivo}
        {entradaDeGaleria}
        <Camara
          preparando={paso.tipo === 'preparando'}
          error={error}
          onTomar={(f, w, h) => void tomar(f, w, h)}
          onSinCamara={() => archivoRef.current?.click()}
          onGaleria={() => galeriaRef.current?.click()}
        />
      </>
    )
  }

  return (
    <div className="min-h-dvh bg-bgsoft px-4 py-6 text-tinta">
      {entradaDeArchivo}
      {entradaDeGaleria}
      <div className="mx-auto flex w-full max-w-sm flex-col gap-4">
        {negocio !== '' && <div className="text-xs text-gris">Facturas de {negocio}</div>}

        {paso.tipo === 'cargando' && <p className="text-sm text-gris">Abriendo</p>}

        {paso.tipo === 'no_sirve' && (
          <div className="rounded-xl border border-linea bg-white p-6">
            <h1 className="text-base font-semibold">No se puede sacar la foto</h1>
            <p className="mt-2 text-sm text-gris">{paso.mensaje}</p>
          </div>
        )}

        {(paso.tipo === 'revisar' || paso.tipo === 'enviando') && (
          <>
            <h1 className="text-lg font-semibold">¿Se ve bien?</h1>
            <div className="flex justify-center rounded-xl border border-linea bg-white p-3">
              <img src={paso.foto.vistaPrevia} alt="La factura, lista para mandar" className="max-h-[55dvh] w-auto" />
            </div>
            <ul className="space-y-1 text-sm">
              <Revision ok={paso.foto.revision.nitida} bien="Se lee la letra" mal="Salió movida: sácala de nuevo" />
              <Revision ok={paso.foto.revision.conLuz} bien="Hay buena luz" mal="Falta luz: busca un lugar más claro" />
              {/* Esto el teléfono no lo puede saber: se recuerda, no se marca como revisado. */}
              <Revision ok recordatorio bien="Revisa que se vea el total, abajo" mal="" />
            </ul>
            {error !== null && <p className="rounded-lg border border-errorlinea bg-errorbg px-3 py-2 text-sm text-error">{error}</p>}
            <button
              type="button"
              disabled={paso.tipo === 'enviando'}
              onClick={() => void enviar(paso.foto)}
              className="min-h-12 rounded-lg bg-acento px-4 text-sm font-semibold text-white disabled:opacity-60"
            >
              {paso.tipo === 'enviando' ? 'Mandando' : 'Mandar'}
            </button>
            <button
              type="button"
              disabled={paso.tipo === 'enviando'}
              onClick={() => otra(paso.foto)}
              className="min-h-12 rounded-lg border border-linea bg-white px-4 text-sm font-medium"
            >
              Sacar otra
            </button>
            <button
              type="button"
              disabled={paso.tipo === 'enviando'}
              onClick={() => galeriaRef.current?.click()}
              className="min-h-11 rounded-lg px-4 text-sm font-medium text-acento disabled:opacity-60"
            >
              Elegir otra de la galería
            </button>
          </>
        )}

        {paso.tipo === 'enviada' && (
          <div className="rounded-xl border border-linea bg-white p-6">
            <h1 className="text-base font-semibold">Lista</h1>
            <p className="mt-2 text-sm text-gris">
              La factura va a aparecer en Compras, en el computador, para revisarla. No entra nada al stock hasta que alguien
              la confirme.
            </p>
            <button
              type="button"
              onClick={() => otra()}
              className="mt-4 min-h-12 w-full rounded-lg bg-acento px-4 text-sm font-semibold text-white"
            >
              Sacar otra factura
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function Revision({ ok, bien, mal, recordatorio = false }: { ok: boolean; bien: string; mal: string; recordatorio?: boolean }) {
  return (
    <li className={`flex items-start gap-2 ${ok ? (recordatorio ? 'text-gris' : '') : 'font-medium text-error'}`}>
      <span
        aria-hidden
        className={`mt-1.5 size-2 shrink-0 rounded-full ${recordatorio ? 'bg-grisclaro' : ok ? 'bg-ok' : 'bg-error'}`}
      />
      {ok ? bien : mal}
    </li>
  )
}

/**
 * LA CÁMARA CON EL MARCO. Busca la hoja en un cuadro chico cada 150 ms. Si la
 * encuentra entera y quieta durante un poco más de un segundo, la saca sola.
 */
function Camara({
  preparando,
  error,
  onTomar,
  onSinCamara,
  onGaleria,
}: {
  preparando: boolean
  error: string | null
  onTomar: (fuente: CanvasImageSource, ancho: number, alto: number) => void
  onSinCamara: () => void
  onGaleria: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [auto, setAuto] = useState(true)
  const [sinCamara, setSinCamara] = useState(false)
  const [aviso, setAviso] = useState('Busca la factura')
  const [lista, setLista] = useState(false)
  const [marco, setMarco] = useState<{ esquinas: Esquinas; ancho: number; alto: number } | null>(null)
  const autoRef = useRef(auto)
  autoRef.current = auto
  const tomadaRef = useRef(false)

  const sacar = useCallback(() => {
    const video = videoRef.current
    if (video === null || video.videoWidth === 0 || tomadaRef.current) return
    tomadaRef.current = true
    onTomar(video, video.videoWidth, video.videoHeight)
  }, [onTomar])

  useEffect(() => {
    let flujo: MediaStream | null = null
    let reloj: number | undefined
    let cancelado = false
    const lienzo = document.createElement('canvas')
    let anterior: Gris | null = null
    let quietos = 0

    async function abrir() {
      if (navigator.mediaDevices?.getUserMedia === undefined) {
        setSinCamara(true)
        return
      }
      try {
        flujo = await navigator.mediaDevices.getUserMedia({
          // 2560 px: la foto se trabaja a 2.400 de lado y con 1.920 la letra chica quedaba justa.
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } },
          audio: false,
        })
      } catch {
        setSinCamara(true)
        return
      }
      // Enfoque continuo donde el navegador lo deja (Android); en el iPhone ya viene así.
      const pista = flujo.getVideoTracks()[0] as MediaStreamTrack | undefined
      await pista
        ?.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] })
        .catch(() => undefined)
      if (cancelado || videoRef.current === null) {
        flujo.getTracks().forEach((t) => t.stop())
        return
      }
      videoRef.current.srcObject = flujo
      await videoRef.current.play().catch(() => undefined)
      reloj = window.setInterval(mirar, CADA_MS)
    }

    function mirar() {
      const video = videoRef.current
      if (video === null || video.videoWidth === 0 || tomadaRef.current) return
      const chica = cuadroChico(video, video.videoWidth, video.videoHeight, lienzo)
      const hoja = buscarHoja(chica)
      const movimiento = anterior === null ? 255 : cuantoSeMovio(anterior, chica)
      anterior = chica
      setMarco(hoja === null ? null : { esquinas: hoja.esquinas, ancho: chica.ancho, alto: chica.alto })
      const sirve = listaParaSacar(hoja)
      setLista(sirve)
      if (hoja === null) {
        setAviso('Busca la factura')
        quietos = 0
      } else if (!sirve) {
        setAviso('Acércate un poco')
        quietos = 0
      } else if (movimiento > MOVIMIENTO_TOLERADO) {
        setAviso('No te muevas')
        quietos = 0
      } else {
        quietos += 1
        setAviso('No te muevas')
        if (autoRef.current && quietos >= CUADROS_QUIETA) sacar()
      }
    }

    void abrir()
    return () => {
      cancelado = true
      if (reloj !== undefined) window.clearInterval(reloj)
      flujo?.getTracks().forEach((t) => t.stop())
    }
  }, [sacar])

  if (sinCamara) {
    return (
      <div className="min-h-dvh bg-bgsoft px-4 py-6 text-tinta">
        <div className="mx-auto w-full max-w-sm rounded-xl border border-linea bg-white p-6">
          <h1 className="text-base font-semibold">Saca la foto de la factura</h1>
          <p className="mt-2 text-sm text-gris">
            Pon la hoja sobre algo oscuro, con buena luz, y que se vea entera, con el total abajo.
          </p>
          {error !== null && <p className="mt-3 text-sm text-error">{error}</p>}
          <button
            type="button"
            onClick={onSinCamara}
            disabled={preparando}
            className="mt-4 min-h-12 w-full rounded-lg bg-acento px-4 text-sm font-semibold text-white disabled:opacity-60"
          >
            {preparando ? 'Preparando' : 'Abrir la cámara'}
          </button>
          <button
            type="button"
            onClick={onGaleria}
            disabled={preparando}
            className="mt-2 min-h-12 w-full rounded-lg px-4 text-sm font-medium text-acento disabled:opacity-60"
          >
            Elegir de la galería
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 flex flex-col bg-[#23272e] text-white">
      <div className="relative flex-1 overflow-hidden">
        <video ref={videoRef} playsInline muted className="absolute inset-0 size-full object-cover" />
        {marco !== null && <Marco {...marco} lista={lista} video={videoRef.current} />}
        <div
          className={`absolute left-1/2 top-[max(16px,env(safe-area-inset-top))] -translate-x-1/2 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold ${
            lista ? 'bg-ok text-white' : 'bg-black/55 text-white'
          }`}
          role="status"
        >
          {preparando ? 'Preparando la foto' : aviso}
        </div>
        {error !== null && (
          <div className="absolute inset-x-4 bottom-4 rounded-lg bg-black/70 px-3 py-2 text-center text-sm">{error}</div>
        )}
      </div>
      <div className="flex h-24 items-center justify-around px-6 pb-[env(safe-area-inset-bottom)]">
        {/* Un botón que se ve: como texto chico y gris nadie lo encontraba. */}
        <button
          type="button"
          onClick={onGaleria}
          disabled={preparando}
          className="flex w-16 flex-col items-center gap-1 text-xs font-medium text-white disabled:opacity-50"
        >
          <span className="grid size-11 place-items-center rounded-lg border border-white/50 bg-white/10">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
              <rect x="3.5" y="5" width="17" height="14" rx="2" />
              <circle cx="9" cy="10" r="1.6" />
              <path d="M4 17l4.5-4.5 3.5 3.5 3-3 5 5" strokeLinejoin="round" />
            </svg>
          </span>
          Galería
        </button>
        <button
          type="button"
          onClick={sacar}
          disabled={preparando}
          aria-label="Sacar la foto"
          className="grid size-16 place-items-center rounded-full border-4 border-white disabled:opacity-50"
        >
          <span className="size-12 rounded-full bg-white" />
        </button>
        <button
          type="button"
          onClick={() => setAuto((a) => !a)}
          className="w-16 text-center text-xs leading-tight text-white/70"
          aria-pressed={auto}
        >
          <span className={`block font-semibold ${auto ? 'text-[#ffd60a]' : ''}`}>Auto</span>
          <span className={auto ? '' : 'font-semibold text-[#ffd60a]'}>Manual</span>
        </button>
      </div>
    </div>
  )
}

/**
 * Las cuatro esquinas sobre el video. El video llena la pantalla recortado
 * (`object-cover`), así que las esquinas se llevan a la misma escala y corrimiento.
 */
function Marco({
  esquinas,
  ancho,
  alto,
  lista,
  video,
}: {
  esquinas: Esquinas
  ancho: number
  alto: number
  lista: boolean
  video: HTMLVideoElement | null
}) {
  if (video === null) return null
  const vw = video.clientWidth
  const vh = video.clientHeight
  const escala = Math.max(vw / ancho, vh / alto)
  const dx = (vw - ancho * escala) / 2
  const dy = (vh - alto * escala) / 2
  const puntos = esquinas.map((p) => `${p.x * escala + dx},${p.y * escala + dy}`).join(' ')
  return (
    <svg className="pointer-events-none absolute inset-0 size-full" aria-hidden>
      <polygon
        points={puntos}
        fill={lista ? 'rgba(0,112,243,0.14)' : 'none'}
        stroke={lista ? '#0070f3' : 'rgba(255,255,255,0.6)'}
        strokeWidth={3}
        strokeDasharray={lista ? undefined : '8 6'}
        strokeLinejoin="round"
      />
    </svg>
  )
}
