import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AVISO_DEL_CELULAR,
  BAJADA_DE_DESCARGAR,
  INSTALADORES,
  PASOS_PARA_INSTALAR,
  TITULAR_DE_DESCARGAR,
  VERSION_DE_LA_CAJA,
  sistemaDelVisitante,
  type Sistema,
} from '../lib/descargar'
import { PROVEEDOR } from '../lib/textos-legales'
import { esLaPaginaDelServidor } from '../lib/prerender'
import { PAGINAS, TITULO_DEL_CASCARON } from '../../servidor/metadatos.js'

/**
 * LA PÁGINA PARA DESCARGAR LA CAJA, pública en `/descargar`.
 *
 * Baja el programa de la caja (`escritorio/`). La forma la eligió Danilo en el
 * lienzo de mockups (31-10-2026): la D2, un solo botón grande con el sistema
 * del computador que la abrió, el otro en una línea chica, la caja de verdad y
 * los tres pasos para instalarla.
 *
 * Se prerenderiza con el botón de Windows (Google no tiene sistema, y casi
 * todas las cajas son Windows); al montarse mira el computador y lo cambia.
 *
 * El texto y los enlaces viven en `lib/descargar.ts`.
 */
export function Descargar() {
  // `undefined` mientras no se sabe: así el primer dibujo calza con el del servidor.
  const [sistema, setSistema] = useState<Sistema | null | undefined>(undefined)

  useEffect(() => {
    setSistema(sistemaDelVisitante(navigator.userAgent, navigator.maxTouchPoints))
    // Lo mismo que hacen la vitrina y las otras páginas públicas.
    document.title = PAGINAS['/descargar'].titulo
    document.documentElement.classList.add('vitrina')
    if (!esLaPaginaDelServidor('/descargar', document.getElementById('root')?.dataset.prerender, window.history.state?.idx)) {
      window.scrollTo(0, 0)
    }
    return () => {
      document.title = TITULO_DEL_CASCARON
      document.documentElement.classList.remove('vitrina')
    }
  }, [])

  return (
    <div className="min-h-full bg-papel text-tintacalida">
      <Barra />
      <main className="mx-auto flex w-full max-w-6xl flex-col items-center px-5 pb-4 pt-16 text-center sm:px-8 lg:pt-24">
        <h1 className="max-w-[16ch] text-[2.5rem] font-normal leading-[1.02] tracking-[-0.05em] text-balance sm:text-[3.6rem] lg:text-[4.5rem]">
          {TITULAR_DE_DESCARGAR}
        </h1>
        <p className="mt-7 max-w-[640px] text-lg leading-relaxed text-tintasuave">{BAJADA_DE_DESCARGAR}</p>
        {sistema === null ? <ParaElCelular /> : <Boton sistema={sistema ?? 'windows'} />}
        <figure className="mt-16 w-full max-w-[880px] overflow-hidden rounded-xl border border-black/10 bg-white shadow-[0_1px_0_rgba(10,20,40,.04),0_40px_64px_-36px_rgba(10,20,40,.45)] lg:mt-[72px]">
          <div className="flex items-center gap-2 border-b border-black/10 px-4 py-2.5">
            {[0, 1, 2].map((i) => (
              <span key={i} aria-hidden className="size-2.5 rounded-full bg-lineapapel" />
            ))}
            <span className="ml-2 font-mono text-xs text-tintaligera">HiGestio Caja</span>
          </div>
          <img
            src="/vitrina/caja-instalada.webp"
            alt="La caja instalada: la cuenta a la izquierda y el total con Cobrar a la derecha"
            width={1600}
            height={900}
            className="block h-auto w-full"
          />
        </figure>
        <ol aria-label="Cómo se instala" className="mt-16 w-full max-w-[720px] lg:mt-[72px]">
          {PASOS_PARA_INSTALAR.map((p, i) => (
            <li key={p.titulo} className="flex items-baseline gap-4 border-t border-lineapapel py-[18px] text-left">
              <span className="shrink-0 font-mono text-sm text-acento">{i + 1}</span>
              <span className="text-base leading-relaxed">
                <strong className="font-medium">{p.titulo}.</strong> <span className="text-tintasuave">{p.texto}</span>
              </span>
            </li>
          ))}
        </ol>
        <footer className="mt-28 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 pb-14 text-sm text-tintaligera">
          <span>
            HiGestio Caja {VERSION_DE_LA_CAJA} · {PROVEEDOR.razonSocial} · RUT {PROVEEDOR.rut}
          </span>
          <Link to="/" className="hover:text-tintacalida">
            higestio.com
          </Link>
          <Link to="/terminos" className="hover:text-tintacalida">
            Términos
          </Link>
          <Link to="/privacidad" className="hover:text-tintacalida">
            Privacidad
          </Link>
        </footer>
      </main>
    </div>
  )
}

const enlaceDeBarra = 'rounded-full px-3 py-2 text-sm text-tintasuave transition-colors hover:text-tintacalida'

function Barra() {
  return (
    <header className="sticky top-0 z-30 border-b border-lineapapel bg-papel/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
        <Link to="/" className="flex items-center gap-3.5">
          <img src="/marca/logo-barra.webp" alt="HiGestio" width={292} height={84} className="h-7 w-auto" />
          <span className="hidden border-l border-lineapapel pl-3.5 text-sm text-tintasuave sm:inline">Caja para el computador</span>
        </Link>
        <div className="flex items-center gap-2">
          <a href="/#precios" className={`${enlaceDeBarra} hidden md:inline`}>
            Plan para negocios
          </a>
          <Link
            to="/login"
            className="whitespace-nowrap rounded-full bg-acento px-4 py-2 text-sm font-medium text-white transition-[filter] hover:brightness-110"
          >
            Entrar
          </Link>
        </div>
      </div>
    </header>
  )
}

function IconoDeBajar() {
  return (
    <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 4v12" />
      <path d="m6 10 6 6 6-6" />
      <path d="M5 20h14" />
    </svg>
  )
}

/** El botón del computador que abrió la página, y el otro sistema en chico. */
function Boton({ sistema }: { sistema: Sistema }) {
  const este = INSTALADORES[sistema]
  const otro = INSTALADORES[sistema === 'windows' ? 'mac' : 'windows']
  return (
    <>
      <a
        href={este.enlace}
        className="mt-10 inline-flex min-h-[60px] items-center justify-center gap-2.5 rounded-full bg-acento px-10 text-[17px] font-medium text-white transition-[filter] hover:brightness-110"
      >
        <IconoDeBajar />
        Descargar para {este.nombre}
      </a>
      <p className="mt-3.5 text-sm text-tintasuave">
        {este.tamano} · {este.requisito} ·{' '}
        <a href={otro.enlace} className="text-tintacalida underline underline-offset-2 hover:text-acento">
          ¿Tienes {otro.nombre}? Descárgalo para {otro.nombre}
        </a>
      </p>
    </>
  )
}

/** En el celular no hay qué instalar: se dice para qué es, y quedan los dos enlaces. */
function ParaElCelular() {
  return (
    <div className="mt-10 w-full max-w-[420px] rounded-2xl border border-lineapapel px-6 py-5">
      <p className="text-base leading-relaxed">{AVISO_DEL_CELULAR}</p>
      <p className="mt-3 text-sm text-tintasuave">
        {Object.values(INSTALADORES).map((i, n) => (
          <span key={i.nombre} className="whitespace-nowrap">
            {n > 0 && ' · '}
            <a href={i.enlace} className="text-tintacalida underline underline-offset-2">
              Para {i.nombre}
            </a>{' '}
            ({i.tamano})
          </span>
        ))}
      </p>
    </div>
  )
}
