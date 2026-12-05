import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Aparece } from './Aparece'
import { BarraDeLaVitrina, Enlace, Flecha, PieDeLaVitrina } from './BarraDeLaVitrina'
import { Papel } from './vitrina'
import { PAGINAS } from '../../servidor/metadatos.js'
import { idDeLaSeccion, nombreDeLaPagina, useCabezaDeLaVitrina } from '../lib/vitrina/paginas'
import { ANCHO_EN_PANTALLA_MEDIA_COLUMNA, versionesDeLaFoto } from '../lib/imagenes-de-la-vitrina'
import { ADICIONALES_DEL_PLAN, DIAS_DE_PRUEBA, EL_PLAN, enlaceAlRegistro, precioChileno } from '../lib/landing'
import { ENLACE_DEL_RESTAURANT, PRECIO_DEL_RESTAURANT } from '../lib/restaurantes'
import { PANTALLAS } from '../lib/vitrina/pantallas'
import type { PaginaDeContenido as Pagina, PlanillaDeLaPagina, Pregunta, Seccion, Visual } from '../lib/vitrina/tipos'
import { VIDEOS, type CodigoDeVideo } from '../lib/vitrina/videos'
import { PLANILLAS_GRATIS, nombreDelArchivo } from '../lib/vitrina/planillas'
import { capturar } from '../lib/analitica'

/**
 * LA PIEZA DE LAS PÁGINAS DE CONTENIDO (24-11-2026): los rubros, las
 * funciones y las guías del SII, cada una en su dirección y con su búsqueda.
 *
 * Todas se ven como la portada (la "M5"): la misma barra y el mismo pie, el
 * blanco de toda la página, el título a la izquierda y una raya fina entre
 * secciones. Lo único que cambia de una a otra es el texto, que vive en
 * `lib/vitrina/` y lo revisa `contenido.test.ts`.
 *
 * Hay tres formas:
 * - `PaginaDeVenta` (rubros y funciones): el titular con su pantalla o su
 *   video al lado, las secciones alternando texto e imagen, el precio, las
 *   preguntas, las páginas que van con esta y el cierre.
 * - `PaginaDeGuia` (las guías del SII): una columna de lectura, con la fecha
 *   en que se revisó, el índice, las fuentes y el recuadro de HiGestio.
 * - `PaginaDeHerramienta` (las planillas gratis): el botón para bajarla con
 *   la planilla dibujada al lado, una columna de lectura y, al final, cómo se
 *   hace lo mismo en HiGestio, con la prueba.
 *
 * Las tres llevan migas (Inicio, Rubros, Botillería) con sus datos para
 * Google en el mismo HTML, y se prerenderizan como la portada.
 */

/* LAS MEDIDAS DE LA PORTADA. Las mismas, para que se lea como un solo sitio. */
export const ANCHO = 'mx-auto w-full max-w-6xl px-6'
export const SECCION = 'scroll-mt-20 border-t border-lineapapel py-16 lg:py-20'
export const TITULO = 'text-[2.1rem] font-bold leading-[1.05] tracking-[-0.035em] text-balance sm:text-[2.75rem]'
export const BAJADA = 'mt-4 max-w-xl text-lg leading-relaxed text-tintasuave text-pretty'
export const botonAzul =
  'inline-flex min-h-12 items-center justify-center whitespace-nowrap rounded-full bg-acento px-7 text-[15px] font-semibold text-white transition-[filter] hover:brightness-110'
export const botonBorde =
  'inline-flex min-h-12 items-center justify-center whitespace-nowrap rounded-full border border-tintacalida px-7 text-[15px] font-semibold transition-colors hover:bg-tintacalida hover:text-papel'

/** El titular de una sección, a la izquierda, con su frase si lleva. */
export function Titular({ titulo, bajada }: { titulo: string; bajada?: string }) {
  return (
    <>
      <h2 className={TITULO}>{titulo}</h2>
      {bajada !== undefined && <p className={BAJADA}>{bajada}</p>}
    </>
  )
}

/**
 * LAS MIGAS: dónde está la persona dentro del sitio. Llevan sus datos para
 * Google en el mismo HTML (microdatos de schema.org), así no hace falta otro
 * bloque de datos estructurados por página.
 */
export function Migas({ pasos }: { pasos: { nombre: string; a?: string }[] }) {
  return (
    <nav aria-label="Estás en" className={`${ANCHO} pt-6 text-sm text-tintasuave`}>
      <ol itemScope itemType="https://schema.org/BreadcrumbList" className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {pasos.map((paso, i) => (
          <li key={paso.nombre} itemProp="itemListElement" itemScope itemType="https://schema.org/ListItem" className="flex items-center gap-2">
            {i > 0 && (
              <span aria-hidden className="text-tintaligera">
                /
              </span>
            )}
            {paso.a !== undefined ? (
              <Link to={paso.a} itemProp="item" className="hover:text-tintacalida">
                <span itemProp="name">{paso.nombre}</span>
              </Link>
            ) : (
              <span itemProp="name" aria-current="page" className="font-medium text-tintacalida">
                {paso.nombre}
              </span>
            )}
            <meta itemProp="position" content={String(i + 1)} />
          </li>
        ))}
      </ol>
    </nav>
  )
}

/**
 * UN VIDEO DEL SISTEMA: sin sonido, en bucle y sin controles, como una
 * pantalla que se mueve. Se baja recién cuando aparece en pantalla, y si la
 * persona pidió menos movimiento se queda quieto en su póster.
 *
 * El HTML del servidor trae el póster y las dos fuentes: el video arranca acá,
 * en el navegador, cuando se ve.
 */
export function VideoDelSistema({ codigo, prioridad = false }: { codigo: CodigoDeVideo; prioridad?: boolean }) {
  const video = VIDEOS[codigo]
  const ref = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const elemento = ref.current
    if (elemento === null) return
    // Sin `muted` como propiedad, el navegador no deja que arranque solo.
    elemento.muted = true
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    if (typeof IntersectionObserver === 'undefined') {
      void elemento.play().catch(() => {})
      return
    }
    const observador = new IntersectionObserver(
      ([entrada]) => {
        if (entrada.isIntersecting) void elemento.play().catch(() => {})
        else elemento.pause()
      },
      { rootMargin: '200px 0px' },
    )
    observador.observe(elemento)
    return () => observador.disconnect()
  }, [])

  return (
    <figure className="pantalla w-full">
      <video
        ref={ref}
        muted
        loop
        playsInline
        preload={prioridad ? 'auto' : 'none'}
        poster={video.poster}
        width={video.ancho}
        height={video.alto}
        aria-label={video.descripcion}
        className="block h-auto w-full"
      >
        <source src={video.webm} type="video/webm" />
        <source src={video.mp4} type="video/mp4" />
      </video>
    </figure>
  )
}

const ALT_DE_LA_BOLETA =
  'Una boleta electrónica impresa: el negocio, su RUT, marraqueta y huevos, el neto, el IVA, el total de $5.680 y Verifique en www.sii.cl'

/** Lo que acompaña un texto: una pantalla, un video o la boleta impresa. */
export function VisualDeLaVitrina({ visual, prioridad = false }: { visual: Visual; prioridad?: boolean }) {
  if (visual.tipo === 'video') return <VideoDelSistema codigo={visual.codigo} prioridad={prioridad} />
  if (visual.tipo === 'boleta') {
    return (
      <div className="mx-auto w-[13rem] sm:w-[15rem]">
        <Papel>
          <img src="/vitrina/ticket.webp" alt={ALT_DE_LA_BOLETA} width={604} height={782} loading={prioridad ? undefined : 'lazy'} className="block h-auto w-full" />
        </Papel>
      </div>
    )
  }
  const p = PANTALLAS[visual.codigo]
  if (p.marco === 'celular') {
    return (
      <figure className="mx-auto w-[230px] shrink-0 rounded-[36px] bg-tintacalida p-2.5 shadow-[0_28px_48px_-26px_rgba(10,20,40,.55)]">
        <img src={p.src} alt={p.alt} width={p.ancho} height={p.alto} loading={prioridad ? undefined : 'lazy'} className="block h-auto w-full rounded-[26px]" />
      </figure>
    )
  }
  return (
    <figure className="pantalla w-full">
      <img
        src={p.src}
        srcSet={versionesDeLaFoto(p.src, p.ancho)}
        sizes={ANCHO_EN_PANTALLA_MEDIA_COLUMNA}
        alt={p.alt}
        width={p.ancho}
        height={p.alto}
        loading={prioridad ? undefined : 'lazy'}
        fetchPriority={prioridad ? 'high' : undefined}
        className="block h-auto w-full"
      />
    </figure>
  )
}

/** Renglones de una lista: raya fina, sin tildes. */
function Renglones({ cosas }: { cosas: string[] }) {
  return (
    <ul className="mt-5 border-b border-lineapapel text-base leading-snug">
      {cosas.map((c) => (
        <li key={c} className="border-t border-lineapapel py-2.5">
          {c}
        </li>
      ))}
    </ul>
  )
}

/** Pasos en orden: el número va en la letra de lo impreso, como una boleta. */
function Pasos({ pasos }: { pasos: string[] }) {
  return (
    <ol className="mt-5 border-b border-lineapapel text-base leading-snug">
      {pasos.map((paso, i) => (
        <li key={paso} className="flex gap-4 border-t border-lineapapel py-3">
          <span aria-hidden className="w-6 shrink-0 font-mono text-sm font-semibold text-acento tabular-nums">
            {String(i + 1).padStart(2, '0')}
          </span>
          <span>{paso}</span>
        </li>
      ))}
    </ol>
  )
}

function TablaDeLaSeccion({ tabla }: { tabla: NonNullable<Seccion['tabla']> }) {
  return (
    <div className="mt-6 overflow-x-auto rounded-xl border border-lineapapel">
      <table className="w-full min-w-[520px] border-collapse text-left text-[15px]">
        <thead>
          <tr className="bg-papelhondo">
            {tabla.encabezados.map((e) => (
              <th key={e} scope="col" className="px-4 py-3 text-xs font-bold uppercase tracking-[0.06em] text-tintasuave">
                {e}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {tabla.filas.map((fila) => (
            <tr key={fila.join('|')} className="border-t border-lineapapel">
              {fila.map((celda, i) => (
                <td key={i} className="px-4 py-3 align-top leading-snug">
                  {celda}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** El cuerpo de una sección: sus párrafos y lo que traiga. */
function CuerpoDeLaSeccion({ seccion }: { seccion: Seccion }) {
  return (
    <>
      {seccion.parrafos.map((parrafo) => (
        <p key={parrafo} className="mt-3 text-[17px] leading-relaxed text-tintasuave">
          {parrafo}
        </p>
      ))}
      {seccion.lista !== undefined && <Renglones cosas={seccion.lista} />}
      {seccion.pasos !== undefined && <Pasos pasos={seccion.pasos} />}
      {seccion.tabla !== undefined && <TablaDeLaSeccion tabla={seccion.tabla} />}
    </>
  )
}

/**
 * LAS PREGUNTAS, todas abiertas: la respuesta se lee sin tocar nada. Es lo
 * mismo que hace la portada, y Google también la lee así.
 */
export function Preguntas({ preguntas, titulo = 'Preguntas frecuentes.' }: { preguntas: Pregunta[]; titulo?: string }) {
  if (preguntas.length === 0) return null
  return (
    <section id="preguntas" className={SECCION}>
      <div className={`${ANCHO} grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16`}>
        <Aparece>
          <Titular titulo={titulo} />
        </Aparece>
        <Aparece retraso={100}>
          <div>
            {preguntas.map((q) => (
              <div key={q.pregunta} className="border-t border-lineapapel py-5">
                <h3 className="text-lg font-bold leading-snug tracking-[-0.01em]">{q.pregunta}</h3>
                <p className="mt-2 text-[16px] leading-relaxed text-tintasuave">{q.respuesta}</p>
              </div>
            ))}
          </div>
        </Aparece>
      </div>
    </section>
  )
}

/** LAS PÁGINAS QUE VAN CON ESTA: es lo que une el sitio para Google y para la persona. */
export function Relacionadas({ rutas, titulo = 'Sigue leyendo.' }: { rutas: string[]; titulo?: string }) {
  if (rutas.length === 0) return null
  return (
    <section id="relacionadas" className={SECCION}>
      <div className={ANCHO}>
        <Aparece>
          <Titular titulo={titulo} />
        </Aparece>
        <Aparece retraso={100} className="mt-8 grid gap-x-7 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
          {rutas.map((ruta) => (
            <Link key={ruta} to={ruta} className="group flex flex-col border-t-2 border-tintacalida py-5">
              <span className="inline-flex items-center gap-1.5 text-lg font-bold leading-tight tracking-[-0.01em] group-hover:text-acento">
                {nombreDeLaPagina(ruta)} <Flecha />
              </span>
              <span className="mt-1.5 text-[15px] leading-snug text-tintasuave">{PAGINAS[ruta]?.descripcion}</span>
            </Link>
          ))}
        </Aparece>
      </div>
    </section>
  )
}

/**
 * EL PRECIO DE LA PÁGINA: el del plan único de HiGestio, con lo que se le
 * suma, o el del restaurant. Sale de las mismas constantes que cobra el
 * sistema: nunca se escribe a mano.
 *
 * Hasta el 25-11-2026 cada página elegía entre Inicio y Pyme. Con un solo
 * plan, lo que antes era "del plan Pyme" viene incluido, y lo que suma locales
 * o personas se cuenta como adicional: por eso los adicionales van en la caja,
 * con su precio, y el texto de las páginas no los escribe.
 */
export function CajaDePrecio({ plan }: { plan: NonNullable<Pagina['plan']> }) {
  if (plan === 'restaurant') {
    if (PRECIO_DEL_RESTAURANT === null) return null
    return (
      <PrecioEnCaja
        nombre="Restaurant"
        precio={PRECIO_DEL_RESTAURANT}
        unidad="al mes por local, IVA incluido"
        paraQuien="Con todo adentro: el salón, la cocina, la caja y el cierre. Sin comisión sobre lo que vendes."
        accion={{ texto: 'Crear mi restaurant', a: ENLACE_DEL_RESTAURANT }}
      />
    )
  }
  return (
    <PrecioEnCaja
      nombre={EL_PLAN.nombre}
      precio={EL_PLAN.precio}
      unidad="al mes, IVA incluido"
      paraQuien={`Un solo plan, con todo incluido. Trae ${EL_PLAN.limites}. Si pagas el año, son ${precioChileno(EL_PLAN.precioAnual)}.`}
      sumas={ADICIONALES_DEL_PLAN}
      accion={{ texto: `Probar ${DIAS_DE_PRUEBA} días gratis`, a: enlaceAlRegistro() }}
    />
  )
}

function PrecioEnCaja({
  nombre,
  precio,
  unidad,
  paraQuien,
  sumas,
  accion,
}: {
  nombre: string
  precio: number
  unidad: string
  paraQuien: string
  /** Lo que se suma al plan, con su precio al mes. */
  sumas?: ReadonlyArray<{ que: string; precio: number }>
  accion: { texto: string; a: string }
}) {
  return (
    <section id="precio" className={SECCION}>
      <div className={`${ANCHO} grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16`}>
        <Aparece>
          <Titular titulo="El precio, a la vista." bajada="Sin permanencia, sin instalación y sin cobro por boleta." />
          <Link to="/precios" className="mt-6 inline-flex items-center gap-1.5 text-[15px] font-semibold text-acento hover:underline">
            Ver todos los precios <Flecha />
          </Link>
        </Aparece>
        <Aparece retraso={100}>
          <div className="rounded-2xl border border-lineapapel p-7 sm:p-9">
            <p className="text-[15px] font-bold">{nombre}</p>
            <p className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-mono text-[2.6rem] font-semibold leading-none tracking-[-0.03em] tabular-nums">{precioChileno(precio)}</span>
              <span className="text-[15px] text-tintasuave">{unidad}</span>
            </p>
            <p className="mt-4 text-[16px] leading-relaxed text-tintasuave">{paraQuien}</p>
            {sumas !== undefined && (
              <>
                <p className="mt-6 text-[15px] font-bold">Si creces, sumas al mes:</p>
                <dl className="mt-3 border-b border-lineapapel text-base leading-snug">
                  {sumas.map(({ que, precio: cuanto }) => (
                    <div key={que} className="flex items-baseline justify-between gap-4 border-t border-lineapapel py-2.5">
                      <dt>{que}</dt>
                      <dd className="font-mono font-semibold tabular-nums">{precioChileno(cuanto)}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
            <div className="mt-7">
              <Enlace a={accion.a} className={botonAzul}>
                {accion.texto}
              </Enlace>
            </div>
          </div>
        </Aparece>
      </div>
    </section>
  )
}

/** EL CIERRE: una línea y el botón, como la portada. */
export function Cierre({ titulo, bajada, accion }: { titulo: string; bajada?: string; accion: { texto: string; a: string } }) {
  return (
    <section className={`${SECCION} text-center`}>
      <div className={ANCHO}>
        <Aparece>
          <h2 className={`mx-auto max-w-[22ch] ${TITULO}`}>{titulo}</h2>
          {bajada !== undefined && <p className="mx-auto mt-5 max-w-xl text-lg leading-relaxed text-tintasuave">{bajada}</p>}
          <div className="mt-8 flex justify-center">
            <Enlace a={accion.a} className={botonAzul}>
              {accion.texto}
            </Enlace>
          </div>
        </Aparece>
      </div>
    </section>
  )
}

/** La barra de la vitrina según de qué es la página: HiGestio o el restaurant. */
export function BarraDeLaPagina({ actual, delRestaurant = false }: { actual?: string; delRestaurant?: boolean }) {
  return delRestaurant ? (
    <BarraDeLaVitrina enLaPortada={false} actual={actual} entrar={ENLACE_DEL_RESTAURANT} accion={{ texto: 'Crear mi restaurant', a: ENLACE_DEL_RESTAURANT }} />
  ) : (
    <BarraDeLaVitrina enLaPortada={false} actual={actual} entrar="/login" accion={{ texto: 'Prueba gratis', a: enlaceAlRegistro() }} />
  )
}

/** El marco de toda página de la vitrina: la letra, el blanco, la barra y el pie. */
export function MarcoDeLaVitrina({ barra, children }: { barra: ReactNode; children: ReactNode }) {
  return (
    <div className="letra-jakarta min-h-full overflow-x-clip bg-papel text-tintacalida">
      {barra}
      <main>{children}</main>
      <PieDeLaVitrina enLaPortada={false} />
    </div>
  )
}

/**
 * UNA PÁGINA DE VENTA: un rubro o una función.
 *
 * `migas` dice de qué índice cuelga ("Rubros" o "Producto"), y `actual`, qué
 * entrada de la barra queda marcada.
 */
export function PaginaDeVenta({ pagina, indice }: { pagina: Pagina; indice: { nombre: string; a: string } }) {
  useCabezaDeLaVitrina(pagina.ruta)
  const delRestaurant = pagina.plan === 'restaurant'
  return (
    <MarcoDeLaVitrina barra={<BarraDeLaPagina actual={indice.nombre} delRestaurant={delRestaurant} />}>
      <Migas pasos={[{ nombre: 'Inicio', a: '/' }, indice, { nombre: nombreDeLaPagina(pagina.ruta) }]} />
      <section className={`${ANCHO} grid items-center gap-12 pb-16 pt-8 lg:grid-cols-[1fr_1.1fr] lg:gap-14 lg:pb-20 lg:pt-10`}>
        <div>
          <h1 className="carga text-[2.4rem] font-bold leading-[1.05] tracking-[-0.04em] text-balance sm:text-[3.1rem]">{pagina.h1}</h1>
          <p className="carga mt-6 max-w-xl text-lg leading-relaxed text-tintasuave sm:text-[19px]" style={{ animationDelay: '100ms' }}>
            {pagina.bajada}
          </p>
          <div className="carga mt-8 flex flex-col gap-3 sm:flex-row" style={{ animationDelay: '180ms' }}>
            <Enlace a={pagina.accion.a} className={botonAzul}>
              {pagina.accion.texto}
            </Enlace>
            <Link to={delRestaurant ? '/sistema-para-restaurantes' : '/producto'} className={botonBorde}>
              {delRestaurant ? 'Ver el sistema para restaurantes' : 'Ver todo lo que trae'}
            </Link>
          </div>
        </div>
        {pagina.visual !== undefined && (
          <div className="carga" style={{ animationDelay: '260ms' }}>
            <VisualDeLaVitrina visual={pagina.visual} prioridad />
          </div>
        )}
      </section>

      <div className="border-b border-lineapapel">
        {pagina.secciones.map((s, i) => (
          <section key={s.titulo} className="border-t border-lineapapel">
            <Aparece className={`${ANCHO} grid items-center gap-10 py-14 lg:grid-cols-2 lg:gap-16 lg:py-16`}>
              <div className={s.visual !== undefined && i % 2 === 1 ? 'lg:order-2' : s.visual === undefined ? 'lg:col-span-2 lg:max-w-3xl' : ''}>
                <h2 className="text-[1.75rem] font-bold leading-tight tracking-[-0.03em] text-balance sm:text-[2.1rem]">{s.titulo}</h2>
                <CuerpoDeLaSeccion seccion={s} />
              </div>
              {s.visual !== undefined && (
                <div className={i % 2 === 1 ? 'lg:order-1' : ''}>
                  <VisualDeLaVitrina visual={s.visual} />
                </div>
              )}
            </Aparece>
          </section>
        ))}
      </div>

      {pagina.plan !== undefined && <CajaDePrecio plan={pagina.plan} />}
      <Preguntas preguntas={pagina.preguntas} />
      <Relacionadas rutas={pagina.relacionadas} />
      <Cierre
        titulo={delRestaurant ? 'Tu local, de la primera mesa al cierre.' : 'Tu próxima boleta puede salir de HiGestio.'}
        bajada={delRestaurant ? undefined : `${DIAS_DE_PRUEBA} días gratis, sin tarjeta, sin instalación y sin permanencia.`}
        accion={pagina.accion}
      />
    </MarcoDeLaVitrina>
  )
}

/**
 * UNA GUÍA DEL SII: se lee como un artículo, en una columna, con la fecha en
 * que se revisó contra la norma y de dónde sale cada cosa. Los blogs que hoy
 * salen arriba se equivocan justo en lo que el SII cambió: la fecha y las
 * fuentes son lo que nos distingue.
 */
export function PaginaDeGuia({ pagina }: { pagina: Pagina }) {
  useCabezaDeLaVitrina(pagina.ruta)
  return (
    <MarcoDeLaVitrina barra={<BarraDeLaPagina actual="Guías" />}>
      <Migas pasos={[{ nombre: 'Inicio', a: '/' }, { nombre: 'Guías', a: '/guias' }, { nombre: nombreDeLaPagina(pagina.ruta) }]} />
      <article className={`${ANCHO} pb-16 pt-8 lg:pb-20`}>
        <div className="max-w-[46rem]">
          <h1 className="carga text-[2.3rem] font-bold leading-[1.06] tracking-[-0.035em] text-balance sm:text-[2.9rem]">{pagina.h1}</h1>
          {pagina.revisada !== undefined && (
            <p className="carga mt-5 text-sm text-tintasuave" style={{ animationDelay: '60ms' }}>
              Revisada contra la norma el <time dateTime={pagina.revisada.split('-').reverse().join('-')}>{pagina.revisada}</time> por el equipo de HiGestio.
            </p>
          )}
          <p className="carga mt-6 text-[19px] leading-relaxed text-tintacalida text-pretty" style={{ animationDelay: '100ms' }}>
            {pagina.bajada}
          </p>

          {pagina.secciones.length > 2 && (
            <nav aria-label="En esta guía" className="mt-10 rounded-2xl bg-papelhondo px-6 py-5">
              <p className="text-xs font-bold uppercase tracking-[0.08em] text-tintasuave">En esta guía</p>
              <ol className="mt-3 grid gap-1.5 text-[15px]">
                {pagina.secciones.map((s) => (
                  <li key={s.titulo}>
                    <a href={`#${idDeLaSeccion(s.titulo)}`} className="hover:text-acento">
                      {s.titulo}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          )}

          {pagina.secciones.map((s) => (
            <section key={s.titulo} id={idDeLaSeccion(s.titulo)} className="scroll-mt-24 pt-12">
              <h2 className="text-[1.6rem] font-bold leading-tight tracking-[-0.025em] text-balance sm:text-[1.9rem]">{s.titulo}</h2>
              <CuerpoDeLaSeccion seccion={s} />
            </section>
          ))}

          {pagina.conHigestio !== undefined && (
            <aside className="mt-14 rounded-2xl border border-lineapapel p-7 sm:p-8">
              <p className="text-xs font-bold uppercase tracking-[0.08em] text-acento">Con HiGestio</p>
              <p className="mt-3 text-xl font-bold leading-snug tracking-[-0.015em]">{pagina.conHigestio.titulo}</p>
              <p className="mt-3 text-[16px] leading-relaxed text-tintasuave">{pagina.conHigestio.texto}</p>
              <div className="mt-6">
                <Enlace a={pagina.accion.a} className={botonAzul}>
                  {pagina.accion.texto}
                </Enlace>
              </div>
            </aside>
          )}

          {pagina.fuentes !== undefined && pagina.fuentes.length > 0 && (
            <section className="mt-14">
              <h2 className="text-lg font-bold">Fuentes</h2>
              <ul className="mt-3 grid gap-2 text-[15px] leading-snug">
                {pagina.fuentes.map((f) => (
                  <li key={f.url}>
                    <a href={f.url} target="_blank" rel="noopener noreferrer" className="text-acento hover:underline">
                      {f.texto}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </article>
      <Preguntas preguntas={pagina.preguntas} />
      <Relacionadas rutas={pagina.relacionadas} />
    </MarcoDeLaVitrina>
  )
}

/* ------------------------------------------------------------ HERRAMIENTAS */

function IconoDeDescarga() {
  return (
    <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
    </svg>
  )
}

/**
 * EL BOTÓN QUE BAJA LA PLANILLA: un enlace común al archivo, que está en
 * `dist/herramientas/` con su dirección (lo escribe `vite.config.ts` al
 * construir). Anda sin JavaScript y sin registrarse; la medición solo anota
 * cuál se bajó.
 */
export function BotonDeDescarga({ planilla, className = botonAzul }: { planilla: PlanillaDeLaPagina; className?: string }) {
  const archivo = PLANILLAS_GRATIS[planilla.codigo]
  return (
    <a
      href={archivo.archivo}
      download={nombreDelArchivo(archivo)}
      onClick={() => capturar('herramienta_descargada', { planilla: planilla.codigo })}
      className={`${className} gap-2`}
    >
      <IconoDeDescarga />
      Descargar la planilla
    </a>
  )
}

/** Lo que se baja, en una línea: el formato, las hojas y que es gratis. */
function QueSeBaja({ planilla }: { planilla: PlanillaDeLaPagina }) {
  const archivo = PLANILLAS_GRATIS[planilla.codigo]
  return (
    <p className="text-sm leading-relaxed text-tintasuave">
      Excel (.xlsx), {archivo.hojas.length} hojas. Gratis y sin registrarte. Se abre en Excel, Google Sheets y Numbers.
    </p>
  )
}

/** El amarillo de las celdas que se escriben: el mismo de la planilla (`AMARILLO` en planillas-en-excel.ts). */
const AMARILLO_DE_LA_PLANILLA = 'bg-[#FFF4C2]'

/**
 * LA PLANILLA DIBUJADA: la hoja que se abre primero, con datos de ejemplo,
 * el nombre del archivo arriba y las pestañas de sus hojas abajo. Es una
 * tabla de verdad, así que también se lee sin verla. Lo amarillo es lo que se
 * escribe, como en el archivo.
 */
function VistaDeLaPlanilla({ planilla }: { planilla: PlanillaDeLaPagina }) {
  const archivo = PLANILLAS_GRATIS[planilla.codigo]
  const { vista } = planilla
  // El cuadre no lleva encabezados: la primera columna dice qué es cada renglón.
  const conEtiquetas = vista.encabezados.length === 0
  const calculada = (fila: number, columna: number) =>
    (vista.filasCalculadas ?? []).includes(fila) || (vista.columnasCalculadas ?? []).includes(columna)
  // La hoja para imprimir del fiado va en blanco, como sale en el papel.
  const sinAmarillo = vista.hoja === 'Para imprimir'
  return (
    <figure className="overflow-hidden rounded-2xl border border-lineapapel bg-papel shadow-[0_28px_48px_-30px_rgba(10,20,40,.45)]">
      <div className="flex items-center gap-2 border-b border-lineapapel bg-papelhondo px-4 py-2.5">
        <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="shrink-0 text-acento">
          <rect x="3.5" y="3.5" width="17" height="17" rx="2.5" />
          <path d="M3.5 9.5h17M3.5 15h17M9.5 9.5v11" />
        </svg>
        <span className="truncate font-mono text-[13px] text-tintasuave">{nombreDelArchivo(archivo)}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[13px] tabular-nums sm:text-[14px]">
          <caption className="sr-only">La hoja {vista.hoja} de la planilla, con datos de ejemplo</caption>
          {!conEtiquetas && (
            <thead>
              <tr>
                {vista.encabezados.map((e) => (
                  <th key={e} scope="col" className="border-b-2 border-acento px-2 py-2.5 align-bottom text-[12px] font-bold leading-tight sm:px-3 sm:text-[13px]">
                    {e}
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {vista.filas.map((fila, i) => (
              <tr key={fila.join('|')} className="border-b border-lineapapel last:border-b-0">
                {fila.map((celda, j) => {
                  const etiqueta = conEtiquetas && j === 0
                  const sola = calculada(i, j)
                  const fondo = etiqueta || sola || sinAmarillo ? '' : AMARILLO_DE_LA_PLANILLA
                  // Los montos y las cantidades no se parten; el texto sí, para que en el celular quepa entera.
                  const numero = /^[-$\d]/.test(celda)
                  return etiqueta ? (
                    <th key={j} scope="row" className={`px-2 py-2 font-medium leading-snug sm:px-3 ${sola ? 'font-bold' : ''}`}>
                      {celda}
                    </th>
                  ) : (
                    <td key={j} className={`px-2 py-2 leading-snug sm:px-3 ${numero ? 'whitespace-nowrap' : ''} ${fondo} ${sola ? 'font-bold' : ''} ${celda === 'Faltó' || celda === 'Reponer' ? 'text-[#B42318]' : ''}`}>
                      {celda}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex gap-1 overflow-x-auto border-t border-lineapapel bg-papelhondo px-2 pt-1.5 text-[12px]" aria-hidden>
        {archivo.hojas.map((hoja) => (
          <span key={hoja} className={`whitespace-nowrap rounded-t-md px-3 py-1.5 ${hoja === vista.hoja ? 'bg-papel font-semibold text-tintacalida' : 'text-tintasuave'}`}>
            {hoja}
          </span>
        ))}
      </div>
      <figcaption className="border-t border-lineapapel px-4 py-2.5 text-[13px] text-tintasuave">
        {sinAmarillo ? 'Con datos de ejemplo. Lo que debe se calcula solo si la llenas en el computador.' : 'Con datos de ejemplo. Lo amarillo lo escribes tú; lo demás se calcula solo.'}
      </figcaption>
    </figure>
  )
}

/**
 * CÓMO SE HACE LO MISMO EN HIGESTIO: el cierre de cada herramienta. Lo que
 * dice es lo que promete la página de la función (`pagina`), y el botón lleva
 * a la prueba. Sin precio: el que llega por una planilla gratis todavía no
 * está comprando.
 */
function ConHigestio({ pagina }: { pagina: Pagina }) {
  const con = pagina.conHigestio
  if (con === undefined) return null
  return (
    <section id="con-higestio" className={SECCION}>
      <div className={`${ANCHO} grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16`}>
        <Aparece>
          <p className="text-xs font-bold uppercase tracking-[0.08em] text-acento">Lo mismo, sin planilla</p>
          <h2 className={`mt-3 ${TITULO}`}>{con.titulo}</h2>
        </Aparece>
        <Aparece retraso={100}>
          <div className="rounded-2xl border border-lineapapel p-7 sm:p-9">
            <p className="text-[17px] leading-relaxed text-tintasuave">{con.texto}</p>
            {con.lista !== undefined && <Renglones cosas={con.lista} />}
            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <Enlace a={pagina.accion.a} className={botonAzul}>
                {pagina.accion.texto}
              </Enlace>
              {con.pagina !== undefined && (
                <Link to={con.pagina} className={botonBorde}>
                  Ver cómo funciona
                </Link>
              )}
            </div>
            <p className="mt-4 text-sm text-tintasuave">Sin tarjeta, sin instalación y sin permanencia.</p>
          </div>
        </Aparece>
      </div>
    </section>
  )
}

/**
 * UNA HERRAMIENTA: una planilla gratis. Lo primero es bajarla; después, cómo
 * se usa, en una columna de lectura; y al final, cómo se hace lo mismo en
 * HiGestio.
 */
export function PaginaDeHerramienta({ pagina }: { pagina: Pagina }) {
  useCabezaDeLaVitrina(pagina.ruta)
  const planilla = pagina.planilla
  if (planilla === undefined) throw new Error(`${pagina.ruta} no tiene planilla`)
  return (
    <MarcoDeLaVitrina barra={<BarraDeLaPagina />}>
      <Migas pasos={[{ nombre: 'Inicio', a: '/' }, { nombre: 'Herramientas', a: '/herramientas' }, { nombre: nombreDeLaPagina(pagina.ruta) }]} />
      <section className={`${ANCHO} grid items-center gap-12 pb-16 pt-8 lg:grid-cols-[1fr_1fr] lg:gap-14 lg:pb-20 lg:pt-10`}>
        <div>
          <h1 className="carga text-[2.4rem] font-bold leading-[1.05] tracking-[-0.04em] text-balance sm:text-[3.1rem]">{pagina.h1}</h1>
          <p className="carga mt-6 max-w-xl text-lg leading-relaxed text-tintasuave sm:text-[19px]" style={{ animationDelay: '100ms' }}>
            {pagina.bajada}
          </p>
          <div className="carga mt-8 flex flex-col gap-3 sm:flex-row" style={{ animationDelay: '180ms' }}>
            <BotonDeDescarga planilla={planilla} />
            <a href="#con-higestio" className={botonBorde}>
              Cómo se hace en HiGestio
            </a>
          </div>
          <div className="carga mt-4" style={{ animationDelay: '220ms' }}>
            <QueSeBaja planilla={planilla} />
          </div>
        </div>
        <div className="carga min-w-0" style={{ animationDelay: '260ms' }}>
          <VistaDeLaPlanilla planilla={planilla} />
        </div>
      </section>

      <article className="border-t border-lineapapel">
        <div className={`${ANCHO} pb-16 lg:pb-20`}>
          <div className="max-w-[46rem]">
            {pagina.secciones.map((s) => (
              <section key={s.titulo} id={idDeLaSeccion(s.titulo)} className="scroll-mt-24 pt-12">
                <h2 className="text-[1.6rem] font-bold leading-tight tracking-[-0.025em] text-balance sm:text-[1.9rem]">{s.titulo}</h2>
                <CuerpoDeLaSeccion seccion={s} />
              </section>
            ))}
            <div className="mt-14 flex flex-col gap-4 rounded-2xl bg-papelhondo px-6 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-8">
              <div>
                <p className="text-lg font-bold leading-snug">La planilla es tuya.</p>
                <p className="mt-1 text-[15px] leading-snug text-tintasuave">Bájala, cámbiala y compártela con quien quieras.</p>
              </div>
              <BotonDeDescarga planilla={planilla} />
            </div>
          </div>
        </div>
      </article>
      <Preguntas preguntas={pagina.preguntas} />
      <ConHigestio pagina={pagina} />
      <Relacionadas rutas={pagina.relacionadas} />
    </MarcoDeLaVitrina>
  )
}
