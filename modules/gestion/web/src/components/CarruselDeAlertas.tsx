import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Alerta } from '../lib/alertas-del-negocio'
import { Icono } from './Icono'

/**
 * EL CARRUSEL DE ALERTAS DEL RESUMEN.
 *
 * Muestra de a una las alertas que corresponden hoy (ver `lib/alertas-del-negocio`),
 * las urgentes primero, y pasa sola a la siguiente cada `CADA_MS`. Se queda
 * quieta mientras el mouse está encima o el foco adentro (para leerla o tocar
 * su botón) y, al salir, sigue desde donde iba: la cuenta no vuelve a cero. Nunca
 * se mueve sola para quien pidió menos movimiento en su sistema: ahí se pasa
 * con las flechas.
 *
 * Con una sola alerta no hay flechas ni puntos: es un aviso. Sin alertas no se
 * dibuja nada: el Resumen no muestra un "todo bien" que nadie pidió.
 */

export const CADA_MS = 7000

const TONO = {
  urgente: {
    etiqueta: 'Urgente',
    caja: 'border-errorlinea bg-errorbg',
    color: 'text-error',
    barra: 'bg-error',
  },
  atencion: {
    etiqueta: 'Atención',
    caja: 'border-alertalinea bg-alertabg',
    color: 'text-alerta',
    barra: 'bg-alerta',
  },
} as const

function prefiereMenosMovimiento(): boolean {
  return typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
}

function Flecha({ hacia }: { hacia: 'antes' | 'despues' }) {
  return (
    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={hacia === 'antes' ? 'm14.5 6-6 6 6 6' : 'm9.5 6 6 6-6 6'} />
    </svg>
  )
}

export function CarruselDeAlertas({ alertas }: { alertas: Alerta[] }) {
  const [indice, setIndice] = useState(0)
  const [encima, setEncima] = useState(false)
  const [quieto, setQuieto] = useState(prefiereMenosMovimiento)
  const actual = useRef<string | null>(null)

  // Si la persona cambia "menos movimiento" con el Resumen abierto, se respeta al tiro.
  useEffect(() => {
    const consulta = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : undefined
    if (!consulta) return
    const cambio = () => setQuieto(consulta.matches)
    consulta.addEventListener('change', cambio)
    return () => consulta.removeEventListener('change', cambio)
  }, [])

  const n = alertas.length
  // Cuando llegan datos nuevos (el Resumen se refresca solo), se queda en la misma alerta si sigue
  // estando; si se resolvió, sigue con la que quedó en su lugar.
  const enLaLista = actual.current !== null ? alertas.findIndex((a) => a.id === actual.current) : -1
  const i = enLaLista >= 0 ? enLaLista : Math.min(indice, Math.max(0, n - 1))
  const alerta = alertas[i]
  actual.current = alerta?.id ?? null

  // El reloj es la misma línea de abajo: cuando termina de llenarse pasa a la siguiente. Así, al
  // detenerse, la línea y la cuenta quedan congeladas juntas y siguen juntas desde donde iban.
  const corre = n > 1 && !quieto
  const gira = corre && !encima

  if (!alerta) return null
  const tono = TONO[alerta.nivel]
  const ir = (destino: number) => {
    actual.current = null
    setIndice((destino + n) % n)
  }

  return (
    <section
      aria-roledescription="carrusel"
      aria-label="Alertas del negocio"
      className="mb-4"
      onMouseEnter={() => setEncima(true)}
      onMouseLeave={() => setEncima(false)}
      onFocus={() => setEncima(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEncima(false)
      }}
    >
      <div className={`relative overflow-hidden rounded-lg border transition-colors ${tono.caja}`}>
        <div className="flex items-start gap-3 p-4">
          <span className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-white/70 ${tono.color}`}>
            <Icono nombre="alerta" />
          </span>
          <div
            key={alerta.id}
            role="group"
            aria-roledescription="alerta"
            aria-label={n > 1 ? `${i + 1} de ${n}` : undefined}
            // Mientras gira sola no se anuncia cada cambio; al pasarla a mano, sí.
            aria-live={gira ? 'off' : 'polite'}
            className="anim-flotante min-h-[5.5rem] min-w-0 flex-1"
          >
            <p className={`text-xs font-semibold uppercase tracking-wide ${tono.color}`}>
              {tono.etiqueta}
              {n > 1 && <span className="font-medium normal-case tracking-normal text-gris"> · {i + 1} de {n}</span>}
            </p>
            <p className="mt-0.5 text-sm font-medium text-tinta">{alerta.titulo}</p>
            <p className="mt-0.5 text-sm text-tinta">{alerta.detalle}</p>
            <Link to={alerta.accion.a} className="mt-1.5 inline-flex min-h-9 items-center gap-1 text-sm font-medium text-acento hover:underline">
              {alerta.accion.texto}
              <Flecha hacia="despues" />
            </Link>
          </div>
          {n > 1 && (
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => ir(i - 1)}
                aria-label="Alerta anterior"
                className="flex size-9 items-center justify-center rounded-lg text-gris transition-colors hover:bg-white/70 hover:text-tinta"
              >
                <Flecha hacia="antes" />
              </button>
              <button
                type="button"
                onClick={() => ir(i + 1)}
                aria-label="Alerta siguiente"
                className="flex size-9 items-center justify-center rounded-lg text-gris transition-colors hover:bg-white/70 hover:text-tinta"
              >
                <Flecha hacia="despues" />
              </button>
            </div>
          )}
        </div>
        {n > 1 && (
          <div className="flex items-center px-4 pb-3">
            {/* Cada punto es un botón de 44 px de alto (la regla de casa para lo que se toca), con
                el punto chico adentro. */}
            <div className="-my-3 flex items-center">
              {alertas.map((a, k) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => ir(k)}
                  aria-label={`Alerta ${k + 1}: ${a.titulo}`}
                  aria-current={k === i}
                  className="group flex h-11 items-center px-1"
                >
                  <span
                    className={`block h-2 rounded-full transition-all ${k === i ? `w-5 ${TONO[a.nivel].barra}` : 'w-2 bg-gris/30 group-hover:bg-gris/60'}`}
                  />
                </button>
              ))}
            </div>
          </div>
        )}
        {/* Cuánto falta para la siguiente: una línea que se llena y, al llenarse, pasa a la
            siguiente. Con el mouse encima o el foco adentro se congela donde va; al salir sigue
            desde ahí, sin volver a cero. Parte de cero solo con una alerta nueva. */}
        {corre && (
          <div className="absolute inset-x-0 bottom-0 h-0.5" aria-hidden>
            <div
              key={`${alerta.id}-${i}`}
              className={`h-full origin-left ${tono.barra} opacity-40`}
              style={{
                animationName: 'gestio-llenar',
                animationDuration: `${CADA_MS}ms`,
                animationTimingFunction: 'linear',
                animationFillMode: 'forwards',
                animationPlayState: gira ? 'running' : 'paused',
              }}
              onAnimationEnd={(e) => {
                // Con "menos movimiento" el CSS del sistema acorta toda animación a casi cero: una
                // que terminó antes de tiempo no cuenta, o pasaría de alerta en alerta sin parar.
                if (e.elapsedTime * 1000 < CADA_MS / 2) return
                ir(i + 1)
              }}
            />
          </div>
        )}
      </div>
    </section>
  )
}
