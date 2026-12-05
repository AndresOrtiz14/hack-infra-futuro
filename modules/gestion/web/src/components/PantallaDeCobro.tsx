import { useEffect, useId, useRef } from 'react'
import { loQueSeVe, type Accion, type EstadoDeLaPantalla, type VistaDeCobro } from '../lib/cobro-en-maquina'
import { clp } from '../lib/format'
import { Button } from './ui'

const COLOR_DEL_TITULO: Record<VistaDeCobro['tono'], string> = {
  espera: 'text-tinta',
  pregunta: 'text-tinta',
  ok: 'text-ok',
  error: 'text-error',
}

/**
 * LA PANTALLA DE ESPERA DEL COBRO CON LA MÁQUINA.
 *
 * Tapa el mostrador entero a propósito: mientras la máquina cobra, el carro no
 * se toca, y lo único que el cajero tiene que mirar es el monto, la máquina y lo
 * que está pasando, en letra grande. Qué dice y qué ofrece en cada momento lo
 * decide `loQueSeVe`; acá solo se dibuja.
 *
 * El foco queda en el panel y no en un botón: la pistola del lector termina cada
 * lectura con Enter, y un Enter sobre "Cancelar" cancelaría el cobro. Esc hace
 * lo que la pantalla ofrece para salir, cuando ofrece algo.
 */
export function PantallaDeCobro({
  estado,
  onAccion,
}: {
  estado: EstadoDeLaPantalla
  onAccion: (accion: Accion) => void
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const tituloId = useId()
  const abierta = estado.fase !== 'cerrada'
  const vista = loQueSeVe(estado)

  // Por ref: el teclado se escucha una vez por apertura y tiene que usar lo de ahora.
  const escRef = useRef(vista.esc)
  escRef.current = vista.esc
  const onAccionRef = useRef(onAccion)
  onAccionRef.current = onAccion

  useEffect(() => {
    if (!abierta) return
    const panel = panelRef.current
    const enfocadoAntes = document.activeElement as HTMLElement | null

    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (escRef.current !== null) onAccionRef.current(escRef.current)
        return
      }
      // Los atajos del mostrador (F2 cobra, F4 cambia el documento) no corren con un cobro en la máquina.
      if (e.key === 'F2' || e.key === 'F4') {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      if (e.key !== 'Tab' || panel === null) return
      const botones = Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled])'))
      if (botones.length === 0) {
        e.preventDefault()
        return
      }
      const primero = botones[0]
      const ultimo = botones[botones.length - 1]
      const activo = document.activeElement
      const afuera = !panel.contains(activo) || activo === panel
      if (e.shiftKey && (activo === primero || afuera)) {
        e.preventDefault()
        ultimo.focus()
      } else if (!e.shiftKey && (activo === ultimo || afuera)) {
        e.preventDefault()
        primero.focus()
      }
    }

    document.addEventListener('keydown', onKey)
    const overflowPrevio = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflowPrevio
      enfocadoAntes?.focus?.()
    }
  }, [abierta])

  // Con cada cambio de momento, el foco vuelve al panel: el botón que tenía puede haber desaparecido.
  useEffect(() => {
    if (abierta) panelRef.current?.focus()
  }, [abierta, estado.fase])

  if (!abierta) return null

  const grandes = vista.botones.filter((b) => b.tipo !== 'enlace')
  const enlaces = vista.botones.filter((b) => b.tipo === 'enlace')

  return (
    <div className="anim-velo fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-tinta/30 p-4 backdrop-blur-[2px]">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
        className="anim-panel w-full max-w-xl rounded-2xl border border-linea bg-white px-6 py-8 text-center shadow-[0_16px_48px_rgba(26,34,49,.14)] outline-none sm:px-10"
      >
        <div className="text-sm text-gris">{estado.maquina ? `Cobro en ${estado.maquina}` : 'Cobro en la máquina'}</div>
        {estado.monto > 0 && (
          <div className="mt-1 font-mono text-5xl font-semibold tabular-nums tracking-tight sm:text-6xl">
            {clp(estado.monto)}
          </div>
        )}

        <h2
          id={tituloId}
          aria-live="assertive"
          className={`mt-6 text-2xl font-semibold leading-snug sm:text-3xl ${COLOR_DEL_TITULO[vista.tono]}`}
        >
          {vista.tono === 'espera' && (
            <span
              aria-hidden="true"
              className="mr-3 inline-block h-3 w-3 -translate-y-0.5 rounded-full bg-acento motion-safe:animate-pulse"
            />
          )}
          {vista.titulo}
        </h2>

        {vista.pago && <p className="mt-3 text-lg text-tinta">{vista.pago}</p>}
        {vista.frases.map((frase) => (
          <p key={frase} className="mt-2 text-base leading-relaxed text-gris">
            {frase}
          </p>
        ))}
        {vista.aviso && (
          <p className="mt-4 rounded-lg border border-alertalinea bg-alertabg px-3 py-2 text-sm text-alerta">{vista.aviso}</p>
        )}

        {grandes.length > 0 && (
          <div className={`mt-8 grid gap-3 ${grandes.length === 2 ? 'sm:grid-cols-2' : ''}`}>
            {grandes.map((b) => (
              <Button
                key={b.accion}
                variant={b.tipo === 'principal' ? 'primary' : 'ghost'}
                disabled={b.deshabilitado}
                aria-busy={b.ocupado}
                onClick={() => onAccion(b.accion)}
                className="min-h-14 w-full text-lg font-semibold"
              >
                {b.texto}
              </Button>
            ))}
          </div>
        )}
        {enlaces.map((b) => (
          <button
            key={b.accion}
            type="button"
            disabled={b.deshabilitado}
            aria-busy={b.ocupado}
            onClick={() => onAccion(b.accion)}
            className="mt-4 min-h-11 px-2 text-base font-medium text-acento underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:text-grisclaro"
          >
            {b.texto}
          </button>
        ))}
      </div>
    </div>
  )
}
