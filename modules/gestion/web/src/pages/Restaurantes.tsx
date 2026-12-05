import { useEffect, type ReactNode } from 'react'
import { BarraDeLaVitrina, PieDeLaVitrina } from '../components/BarraDeLaVitrina'
import {
  BAJADA_DE_RESTAURANTES,
  CIERRE_DE_RESTAURANTES,
  COMANDA_DE_EJEMPLO,
  EL_DIA,
  ENLACE_DEL_RESTAURANT,
  ENLACE_PARA_ESCRIBIR,
  EQUIPOS_DEL_RESTAURANT,
  LO_QUE_TRAE,
  PRECIO_DEL_RESTAURANT,
  PREGUNTAS_DE_RESTAURANTES,
  QUIENES_SOMOS_DEL_RESTAURANT,
  TITULAR_DE_RESTAURANTES,
  type MomentoDelDia,
} from '../lib/restaurantes'
import { CORREO_DE_SOPORTE } from '../lib/soporte'
import { PROVEEDOR } from '../lib/textos-legales'
import { esLaPaginaDelServidor } from '../lib/prerender'
import { clp } from '../lib/format'
import { PAGINAS, TITULO_DEL_CASCARON } from '../../servidor/metadatos.js'

/**
 * LA PÁGINA PARA RESTAURANTES, pública en `/sistema-para-restaurantes` (hasta
 * el 24-11-2026 era `/restaurantes`, que ahora redirige acá).
 *
 * Muestra el sistema de restaurant, que vive aparte de HiGestio, y lleva a
 * crear uno. Desde el 03-11-2026 va como la "M5" del lienzo de mockups, igual
 * que la portada: la misma barra y el mismo pie (`BarraDeLaVitrina`), con
 * Restaurantes marcado, y cada sección con el título a la izquierda. Danilo
 * pidió el restaurant en su propia página, no junto a la portada.
 *
 * El orden: la portada con el plano del salón, todo lo que trae, un día de las
 * 12:00 a las 23:30 con su pantalla, los equipos, el precio, quiénes somos, las
 * preguntas y el cierre.
 *
 * Se prerenderiza igual que la portada, para que Google la lea sin JavaScript.
 * El texto vive en `lib/restaurantes.ts`, y una prueba vigila que no prometa
 * lo que el restaurant todavía no hace (la boleta, las máquinas de tarjetas).
 */
export function Restaurantes() {
  useEffect(() => {
    // Lo mismo que hacen la vitrina y la página para empresas.
    document.title = PAGINAS['/sistema-para-restaurantes'].titulo
    document.documentElement.classList.add('vitrina')
    if (!esLaPaginaDelServidor('/sistema-para-restaurantes', document.getElementById('root')?.dataset.prerender, window.history.state?.idx)) {
      window.scrollTo(0, 0)
    }
    return () => {
      document.title = TITULO_DEL_CASCARON
      document.documentElement.classList.remove('vitrina')
    }
  }, [])

  return (
    <div className="letra-jakarta min-h-full overflow-x-clip bg-papel text-tintacalida">
      <BarraDeLaVitrina
        enLaPortada={false}
        actual="Rubros"
        entrar={ENLACE_DEL_RESTAURANT}
        accion={{ texto: 'Crear mi restaurant', a: ENLACE_DEL_RESTAURANT }}
      />
      <main>
        <Heroe />
        <LoQueTrae />
        <ElDia />
        <Equipos />
        <Precio />
        <QuienesSomos />
        <Preguntas />
        <Cierre />
      </main>
      <PieDeLaVitrina enLaPortada={false} />
    </div>
  )
}

/* Las mismas medidas de la portada. */
const ANCHO = 'mx-auto w-full max-w-6xl px-6'
const SECCION = 'scroll-mt-20 border-t border-lineapapel py-16 lg:py-20'
const TITULO = 'text-[2.1rem] font-bold leading-[1.05] tracking-[-0.035em] text-balance sm:text-[2.75rem]'

const botonAzul =
  'inline-flex min-h-12 items-center justify-center whitespace-nowrap rounded-full bg-acento px-7 text-[15px] font-semibold text-white transition-[filter] hover:brightness-110'
const botonBorde =
  'inline-flex min-h-12 items-center justify-center whitespace-nowrap rounded-full border border-tintacalida px-7 text-[15px] font-semibold transition-colors hover:bg-tintacalida hover:text-papel'

/** Una sección: la raya fina arriba, el título a la izquierda con su frase, y lo que muestra. */
function Seccion({ id, titulo, frase, children }: { id: string; titulo: string; frase?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-titulo`} className={SECCION}>
      <div className={ANCHO}>
        <h2 id={`${id}-titulo`} className={TITULO}>
          {titulo}
        </h2>
        {frase !== undefined && <p className="mt-4 max-w-xl text-lg leading-relaxed text-tintasuave text-pretty">{frase}</p>}
        {children}
      </div>
    </section>
  )
}

/** Una sección en dos columnas: el título a la izquierda y lo que dice a la derecha. */
function SeccionEnDos({ id, titulo, children, aparte }: { id: string; titulo: string; children: ReactNode; aparte?: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-titulo`} className={SECCION}>
      <div className={`${ANCHO} grid gap-8 lg:grid-cols-[1fr_2fr] lg:gap-16`}>
        <div>
          <h2 id={`${id}-titulo`} className={TITULO}>
            {titulo}
          </h2>
          {aparte}
        </div>
        <div>{children}</div>
      </div>
    </section>
  )
}

/** Una pantalla del sistema con su barra de dirección, como en la portada. */
function Pantalla({ src, ancho, alto, alt, className = '', prioridad = false }: { src: string; ancho: number; alto: number; alt: string; className?: string; prioridad?: boolean }) {
  return (
    <figure className={`pantalla w-full ${className}`}>
      <div className="border-b border-navy/10 px-4 py-2 text-left font-mono text-xs text-tintaligera">restaurant.higestio.com</div>
      <img
        src={src}
        alt={alt}
        width={ancho}
        height={alto}
        loading={prioridad ? undefined : 'lazy'}
        fetchPriority={prioridad ? 'high' : undefined}
        className="block h-auto w-full"
      />
    </figure>
  )
}

function Celular({ src, ancho, alto, alt }: { src: string; ancho: number; alto: number; alt: string }) {
  return (
    <figure className="w-[230px] shrink-0 rounded-[36px] bg-tintacalida p-2.5 shadow-[0_28px_48px_-26px_rgba(10,20,40,.55)]">
      <img src={src} alt={alt} width={ancho} height={alto} loading="lazy" className="block h-auto w-full rounded-[26px]" />
    </figure>
  )
}

/** La comanda de cocina, impresa: la personalidad de la boleta de la portada. */
function Comanda() {
  const c = COMANDA_DE_EJEMPLO
  return (
    <div className="isolate">
      <div className="papel w-[300px] px-5 pb-7 pt-6 text-left font-mono text-[14px] leading-relaxed">
        <div className="text-center font-bold">{c.destino}</div>
        <div className="text-center text-[44px] font-bold leading-tight">{c.numero}</div>
        <div className="text-center">{c.mesa}</div>
        <div aria-hidden className="my-3 border-t border-dashed border-tintaligera" />
        {c.platos.map((p) => (
          <div key={p.plato} className="flex gap-3.5">
            <span className="w-[18px] text-right font-bold">{p.cantidad}</span>
            <span>{p.plato}</span>
          </div>
        ))}
        <div aria-hidden className="my-3 border-t border-dashed border-tintaligera" />
        <div className="text-center text-xs text-tintasuave">{c.pie}</div>
      </div>
    </div>
  )
}

/** La portada, como la de HiGestio: el texto a la izquierda y el plano del salón a la derecha. */
function Heroe() {
  return (
    <section className={`${ANCHO} grid items-center gap-12 pb-16 pt-12 lg:grid-cols-[1fr_1.12fr] lg:gap-14 lg:pb-20 lg:pt-16`}>
      <div>
        <h1 className="text-[2.6rem] font-bold leading-[1.04] tracking-[-0.04em] text-balance sm:text-[3.5rem]">{TITULAR_DE_RESTAURANTES}</h1>
        <p className="mt-6 max-w-xl text-lg leading-relaxed text-tintasuave sm:text-[19px]">{BAJADA_DE_RESTAURANTES}</p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <a href={ENLACE_DEL_RESTAURANT} className={botonAzul}>
            Crear mi restaurant
          </a>
          <a href="#el-dia" className={botonBorde}>
            Ver cómo funciona
          </a>
        </div>
        <p className="mt-4 text-sm text-tintasuave">Un sistema hecho para el restaurant, en restaurant.higestio.com</p>
      </div>
      <Pantalla
        src="/vitrina/restaurant-salon.webp"
        ancho={1200}
        alto={735}
        alt="El plano del local con cada mesa, quién la atiende y cuánto lleva"
        prioridad
      />
    </section>
  )
}

/** Todo lo que trae, en seis partes del local, como las columnas de la portada. */
function LoQueTrae() {
  return (
    <Seccion id="lo-que-trae" titulo="Todo lo que trae." frase="Del salón a la cocina y al cierre, en un solo sistema. No hay partes que comprar aparte.">
      <div className="mt-10 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
        {LO_QUE_TRAE.map((bloque) => (
          <div key={bloque.parte}>
            <h3 className="border-b-2 border-tintacalida pb-3 text-[15px] font-bold">{bloque.parte}</h3>
            <ul>
              {bloque.cosas.map((cosa) => (
                <li key={cosa} className="border-b border-lineapapel py-3 text-[15px] leading-snug">
                  {cosa}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Seccion>
  )
}

function Visual({ visual }: { visual: MomentoDelDia['visual'] }) {
  if (visual.tipo === 'comanda') return <Comanda />
  if (visual.tipo === 'celular') return <Celular {...visual} />
  return <Pantalla {...visual} className="max-w-[560px]" />
}

/** Un día en el local: cada momento con su hora y su pantalla, alternando de lado. */
function ElDia() {
  return (
    <Seccion id="el-dia" titulo="Un día en tu restaurant." frase="De las 12:00 a las 23:30, cada momento con su pantalla.">
      <ol className="mt-6 border-b border-lineapapel">
        {EL_DIA.map((m, i) => (
          <li key={m.hora} className="grid items-center gap-10 border-t border-lineapapel py-11 lg:grid-cols-2 lg:gap-16">
            <div className={i % 2 === 1 ? 'lg:order-2' : ''}>
              <div className="font-mono text-[15px] font-medium text-acento">{m.hora}</div>
              <h3 className="mt-2.5 text-[1.75rem] font-bold leading-tight tracking-[-0.03em] sm:text-[2.1rem]">{m.titulo}.</h3>
              <p className="mt-3 max-w-[460px] text-[17px] leading-relaxed text-tintasuave">{m.texto}</p>
            </div>
            <div className={`flex justify-center ${i % 2 === 1 ? 'lg:order-1' : ''}`}>
              <Visual visual={m.visual} />
            </div>
          </li>
        ))}
      </ol>
    </Seccion>
  )
}

const ICONOS_DE_EQUIPOS = [
  'M7 3h10v18H7zM11 18h2',
  'M3 4h18v12H3zM8 20h8M12 16v4',
  'M6 9V3h12v6M6 18H4v-7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7h-2M6 14h12v7H6z',
  'M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 20h.01',
]

function Equipos() {
  return (
    <SeccionEnDos id="equipos" titulo="Con lo que ya tienes.">
      <ul className="grid border-b border-lineapapel sm:grid-cols-2 sm:gap-x-10">
        {EQUIPOS_DEL_RESTAURANT.map((e, i) => (
          <li key={e.nombre} className="flex gap-4 border-t border-lineapapel py-4">
            <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0">
              <path d={ICONOS_DE_EQUIPOS[i]} />
            </svg>
            <div>
              <p className="text-base font-semibold">{e.nombre}</p>
              <p className="mt-0.5 text-sm leading-snug text-tintasuave">{e.que}</p>
            </div>
          </li>
        ))}
      </ul>
    </SeccionEnDos>
  )
}

function Precio() {
  return (
    <SeccionEnDos id="precio" titulo="El precio.">
      <p className="text-lg leading-relaxed">
        Un precio al mes por local, con todo adentro: el salón, la cocina, la caja y el cierre. Sin comisión sobre lo que vendes, ni cobro por mesa o por garzón.
      </p>
      {PRECIO_DEL_RESTAURANT !== null ? (
        <div className="mt-7 flex flex-wrap items-end gap-x-8 gap-y-5">
          <div>
            <div className="font-mono text-5xl font-medium tracking-[-0.03em]">{clp(PRECIO_DEL_RESTAURANT)}</div>
            <div className="mt-1.5 text-base text-tintasuave">al mes por local, IVA incluido</div>
          </div>
          <a href={ENLACE_DEL_RESTAURANT} className={botonAzul}>
            Crear mi restaurant
          </a>
        </div>
      ) : (
        <div className="mt-7">
          <p className="max-w-[520px] text-base leading-relaxed text-tintasuave">
            Cuéntanos cuántos locales y aparatos tienes, y te armamos el precio para tu restaurant.
          </p>
          <a href={ENLACE_PARA_ESCRIBIR} className={`${botonAzul} mt-6`}>
            Pedir el precio
          </a>
        </div>
      )}
    </SeccionEnDos>
  )
}

function QuienesSomos() {
  return (
    <SeccionEnDos id="nosotros" titulo="Quiénes somos.">
      <p className="text-[1.3rem] leading-snug tracking-[-0.01em] text-balance sm:text-[1.4rem]">{QUIENES_SOMOS_DEL_RESTAURANT[0]}</p>
      <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-tintasuave">{QUIENES_SOMOS_DEL_RESTAURANT[1]}</p>
      <p className="mt-5 text-sm text-tintasuave">
        {PROVEEDOR.razonSocial} · {PROVEEDOR.domicilio}
      </p>
    </SeccionEnDos>
  )
}

function Preguntas() {
  return (
    <SeccionEnDos
      id="preguntas"
      titulo="Preguntas frecuentes."
      aparte={
        <p className="mt-5 text-base leading-relaxed text-tintasuave">
          ¿Otra pregunta? Escríbenos a{' '}
          <a href={ENLACE_PARA_ESCRIBIR} className="font-medium text-tintacalida underline decoration-tintaligera/40 underline-offset-4 hover:decoration-tintacalida">
            {CORREO_DE_SOPORTE}
          </a>{' '}
          y te contesta una persona.
        </p>
      }
    >
      <div className="border-t border-lineapapel">
        {PREGUNTAS_DE_RESTAURANTES.map((p) => (
          <div key={p.pregunta} className="border-b border-lineapapel py-5">
            <h3 className="text-lg font-semibold leading-snug tracking-[-0.01em]">{p.pregunta}</h3>
            <p className="mt-2 text-base leading-relaxed text-tintasuave">{p.respuesta}</p>
          </div>
        ))}
      </div>
    </SeccionEnDos>
  )
}

/** El cierre: la invitación a la izquierda y los botones a la derecha, como en la portada. */
function Cierre() {
  return (
    <section id="contacto" aria-labelledby="contacto-titulo" className={SECCION}>
      <div className={`${ANCHO} flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between`}>
        <div>
          <h2 id="contacto-titulo" className={`${TITULO} max-w-[18ch]`}>
            {CIERRE_DE_RESTAURANTES.titulo}
          </h2>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-tintasuave">{CIERRE_DE_RESTAURANTES.bajada}</p>
        </div>
        <div className="shrink-0">
          <div className="flex flex-col gap-3 sm:flex-row">
            <a href={ENLACE_DEL_RESTAURANT} className={botonAzul}>
              Crear mi restaurant
            </a>
            <a href={ENLACE_PARA_ESCRIBIR} className={botonBorde}>
              Escríbenos
            </a>
          </div>
          <p className="mt-3 font-mono text-sm text-tintasuave lg:text-right">{CORREO_DE_SOPORTE}</p>
        </div>
      </div>
    </section>
  )
}
