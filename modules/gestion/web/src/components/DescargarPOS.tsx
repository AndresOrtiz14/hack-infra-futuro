import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { INSTALADORES, instaladoresEnOrden, sistemaDelVisitante, type Sistema } from '../lib/descargar'
import { Icono } from './Icono'

/**
 * "DESCARGAR POS", EN LA CABECERA DE VENDER.
 *
 * El programa de la caja (`escritorio/`) se ofrecía en Configuración y en
 * /descargar, lejos de donde se vende. Acá queda a mano para el que está
 * cobrando en el navegador: un botón, y al tocarlo Windows y Mac, primero el
 * del computador que está mirando.
 *
 * Va en la cabecera y no al lado de la cuenta a propósito: la cuenta vive en
 * POS.tsx, que es zona prohibida (ver CONTRIBUTING). Lo muestra el AppLayout
 * solo en /pos, y solo en pantallas de computador: en un teléfono el programa
 * no corre.
 */
export function DescargarPOS() {
  const [abierto, setAbierto] = useState(false)
  const [propio, setPropio] = useState<Sistema | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setPropio(sistemaDelVisitante(navigator.userAgent, navigator.maxTouchPoints))
  }, [])

  // Cerrar al tocar afuera y con Esc, igual que la campana.
  useEffect(() => {
    if (!abierto) return
    const afuera = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setAbierto(false)
    }
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAbierto(false)
    }
    document.addEventListener('mousedown', afuera)
    document.addEventListener('keydown', tecla)
    return () => {
      document.removeEventListener('mousedown', afuera)
      document.removeEventListener('keydown', tecla)
    }
  }, [abierto])

  return (
    <div ref={ref} className="relative hidden md:block">
      <button
        type="button"
        onClick={() => setAbierto((a) => !a)}
        aria-haspopup="menu"
        aria-expanded={abierto}
        className="flex min-h-11 items-center gap-2 rounded-lg border border-linea px-3 text-sm font-medium text-tinta transition-colors hover:bg-bgsoft"
      >
        <Icono nombre="descargar" />
        Descargar POS
        <span aria-hidden className="text-grisclaro">
          ▾
        </span>
      </button>

      {abierto && (
        <div
          role="menu"
          className="anim-flotante absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-xl border border-linea bg-white p-1.5 shadow-[0_12px_32px_rgba(26,34,49,.10)]"
        >
          {instaladoresEnOrden(propio).map((s) => {
            const i = INSTALADORES[s]
            return (
              <a
                key={s}
                role="menuitem"
                href={i.enlace}
                onClick={() => setAbierto(false)}
                className="flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-bgsoft"
              >
                <Icono nombre="descargar" className="text-acento" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-tinta">Para {i.nombre}</span>
                  <span className="block text-xs text-gris">
                    {i.requisito} · {i.tamano}
                  </span>
                </span>
                {s === propio && (
                  <span className="shrink-0 rounded-md bg-bgsoft px-1.5 py-0.5 text-xs text-gris">Este equipo</span>
                )}
              </a>
            )
          })}
          <div className="my-1 border-t border-linea" />
          <Link
            role="menuitem"
            to="/descargar"
            onClick={() => setAbierto(false)}
            className="block rounded-lg px-3 py-2 text-xs text-gris underline underline-offset-2 transition-colors hover:bg-bgsoft hover:text-tinta"
          >
            Cómo se instala
          </Link>
        </div>
      )}
    </div>
  )
}
