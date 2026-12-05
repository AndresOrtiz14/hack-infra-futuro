import { useEffect, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  BAJADA_DE_EMPRESAS,
  CASOS_DE_EMPRESAS,
  CIERRE_DE_EMPRESAS,
  ENLACE_PARA_REUNION,
  FICHA_DE_LA_EMPRESA,
  HITOS_DE_EMPRESAS,
  LA_EMPRESA,
  PASOS_DE_TRABAJO,
  PREGUNTAS_DE_EMPRESAS,
  RESPONSABLE_DE_EMPRESAS,
  SEGURIDAD_DE_EMPRESAS,
  SERVICIOS_DE_EMPRESAS,
  TITULAR_DE_EMPRESAS,
} from '../lib/empresas'
import { CORREO_DE_SOPORTE } from '../lib/soporte'
import { PROVEEDOR } from '../lib/textos-legales'
import { esLaPaginaDelServidor } from '../lib/prerender'
import { PAGINAS, TITULO_DEL_CASCARON } from '../../servidor/metadatos.js'

/**
 * LA PÁGINA PARA EMPRESAS, pública en `/empresas`.
 *
 * Es el brochure de Gestio SpA para áreas de compras y de tecnología: quiénes
 * somos, qué hacemos, cómo cuidamos los datos, casos y cómo se trabaja. La
 * forma la eligió Danilo en el lienzo de mockups (16-10-2026, "P3 · en grilla
 * pareja"): todo centrado, como la vitrina, con las secciones en columnas
 * parejas para que se lea densa y ordenada.
 *
 * Lleva la ropa de la vitrina (blanco, Geist, un solo azul, la ficha impresa
 * como boleta) y se prerenderiza igual que ella: un registro de proveedores la
 * va a abrir desde un enlace, y Google tiene que poder leerla sin JavaScript.
 *
 * El texto vive en `lib/empresas.ts`.
 */
export function Empresas() {
  useEffect(() => {
    // Lo mismo que hacen la vitrina y las páginas legales (ver `PaginaLegal`).
    document.title = PAGINAS['/empresas'].titulo
    document.documentElement.classList.add('vitrina')
    if (!esLaPaginaDelServidor('/empresas', document.getElementById('root')?.dataset.prerender, window.history.state?.idx)) {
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
      <main>
        <Heroe />
        <LaEmpresa />
        <Servicios />
        <Seguridad />
        <Casos />
        <ComoTrabajamos />
        <Preguntas />
        <Contacto />
      </main>
    </div>
  )
}

const ANCHO = 'mx-auto w-full max-w-6xl px-5 sm:px-8'

const enlaceDeBarra = 'rounded-full px-3 py-2 text-sm text-tintasuave transition-colors hover:text-tintacalida'

const botonAzul =
  'inline-flex min-h-12 items-center justify-center rounded-full bg-acento px-7 text-center text-sm font-medium text-white transition-[filter] hover:brightness-110'

const botonBorde =
  'inline-flex min-h-12 items-center justify-center rounded-full border border-tintacalida px-7 text-center text-sm font-medium transition-colors hover:bg-tintacalida hover:text-papel'

function Barra() {
  return (
    <header className="sticky top-0 z-30 border-b border-lineapapel bg-papel/90 backdrop-blur-md">
      <div className={`${ANCHO} flex h-16 items-center justify-between gap-4`}>
        <Link to="/" className="flex items-center gap-3.5">
          <img src="/marca/logo-barra.webp" alt="HiGestio" width={292} height={84} className="h-7 w-auto" />
          <span className="hidden border-l border-lineapapel pl-3.5 text-sm text-tintasuave sm:inline">Empresas</span>
        </Link>
        <nav aria-label="Secciones" className="hidden items-center gap-0.5 lg:flex">
          <a href="#empresa" className={enlaceDeBarra}>
            La empresa
          </a>
          <a href="#servicios" className={enlaceDeBarra}>
            Servicios
          </a>
          <a href="#seguridad" className={enlaceDeBarra}>
            Seguridad
          </a>
          <a href="#casos" className={enlaceDeBarra}>
            Casos
          </a>
          <a href="#contacto" className={enlaceDeBarra}>
            Contacto
          </a>
        </nav>
        <div className="flex items-center gap-2">
          <Link to="/" className={`${enlaceDeBarra} hidden md:inline`}>
            Plan para negocios
          </Link>
          <a
            href={ENLACE_PARA_REUNION}
            className="whitespace-nowrap rounded-full bg-acento px-4 py-2 text-sm font-medium text-white transition-[filter] hover:brightness-110"
          >
            Agendar una reunión
          </a>
        </div>
      </div>
    </header>
  )
}

function Heroe() {
  return (
    <section className={`${ANCHO} flex flex-col items-center pb-4 pt-16 text-center lg:pt-24`}>
      <h1 className="max-w-[19ch] text-[2.5rem] font-normal leading-[1.02] tracking-[-0.05em] text-balance sm:text-[3.6rem] lg:text-[4.5rem]">
        {TITULAR_DE_EMPRESAS}
      </h1>
      <p className="mt-7 max-w-[660px] text-lg leading-relaxed text-tintasuave">{BAJADA_DE_EMPRESAS}</p>
      <div className="mt-9 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
        <a href={ENLACE_PARA_REUNION} className={botonAzul}>
          Agendar una reunión
        </a>
        <a href="#empresa" className={botonBorde}>
          Ver la ficha de la empresa
        </a>
      </div>
      <ul className="mt-16 grid w-full max-w-3xl grid-cols-2 gap-y-6 md:flex md:justify-center">
        {HITOS_DE_EMPRESAS.map((hito, i) => (
          <li key={hito.titulo} className={`px-4 md:whitespace-nowrap md:px-7 ${i % 2 ? 'border-l border-lineapapel' : ''} ${i ? 'md:border-l md:border-lineapapel' : ''}`}>
            <span className="block text-base font-medium">{hito.titulo}</span>
            <span className="mt-1 block text-sm text-tintasuave">{hito.detalle}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Cada sección: la raya fina arriba, el título y una frase al centro, y lo que muestra. */
function Seccion({ id, titulo, frase, children }: { id: string; titulo: string; frase: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-titulo`} className="mt-24 scroll-mt-16 border-t border-lineapapel pt-20 lg:mt-28 lg:pt-24">
      <div className={`${ANCHO} flex flex-col items-center text-center`}>
        <h2 id={`${id}-titulo`} className="max-w-[22ch] text-[2.2rem] font-normal leading-[1.05] tracking-[-0.045em] text-balance sm:text-5xl">
          {titulo}
        </h2>
        <p className="mt-4 max-w-[620px] text-lg leading-relaxed text-tintasuave">{frase}</p>
        {children}
      </div>
    </section>
  )
}

/** Un renglón con puntos guía, como la lista de precios de la vitrina. */
function Renglon({ dato, valor, fuerte = true }: { dato: string; valor: string; fuerte?: boolean }) {
  return (
    <div className="flex items-baseline gap-2.5">
      <span>{dato}</span>
      <span aria-hidden className="min-w-6 flex-1 -translate-y-1 border-b border-dotted border-tintaligera" />
      <span className={`text-right ${fuerte ? 'font-medium' : ''}`}>{valor}</span>
    </div>
  )
}

function LaEmpresa() {
  return (
    <Seccion id="empresa" titulo="La empresa" frase="Quiénes somos y los datos que pide un registro de proveedores.">
      <div className="mt-14 grid w-full max-w-5xl items-center gap-12 text-left md:grid-cols-[1fr_420px] md:gap-16">
        <div>
          {LA_EMPRESA.map((parrafo, i) => (
            <p key={i} className={`text-[17px] leading-relaxed ${i ? 'mt-4 text-tintasuave' : ''}`}>
              {parrafo}
            </p>
          ))}
        </div>
        {/* La ficha, impresa como boleta: es el objeto de la marca. */}
        <div className="isolate mx-auto w-full max-w-[420px]">
          <div className="papel px-4 pb-7 pt-7 font-mono text-[12px] leading-normal sm:px-6 sm:text-[13px]">
            <p className="text-center text-[15px] font-bold">{PROVEEDOR.razonSocial.toUpperCase()}</p>
            <p className="text-center">RUT {PROVEEDOR.rut}</p>
            <div className="my-3.5 border-t border-dashed border-tintaligera" />
            <div className="flex flex-col gap-1.5">
              {FICHA_DE_LA_EMPRESA.map((fila) => (
                <Renglon key={fila.dato} dato={fila.dato} valor={fila.valor} fuerte={false} />
              ))}
            </div>
            <div className="my-3.5 border-t border-dashed border-tintaligera" />
            <p className="text-center">{CORREO_DE_SOPORTE}</p>
          </div>
        </div>
      </div>
    </Seccion>
  )
}

function Servicios() {
  return (
    <Seccion id="servicios" titulo="Servicios" frase="Cuatro áreas, todas desarrolladas y operadas por el mismo equipo.">
      <div className="mt-14 grid w-full max-w-6xl text-left md:grid-cols-2">
        {SERVICIOS_DE_EMPRESAS.map((servicio, i) => (
          <div
            key={servicio.titulo}
            className={`py-10 md:px-11 md:py-11 ${i ? 'border-t border-lineapapel' : ''} ${i === 1 ? 'md:border-t-0' : ''} ${i % 2 ? 'md:border-l md:border-lineapapel' : ''}`}
          >
            <p className="font-mono text-sm text-tintasuave">{i + 1}</p>
            <h3 className="mt-2 text-[26px] font-medium leading-tight tracking-[-0.025em]">{servicio.titulo}</h3>
            <p className="mb-5 mt-2.5 text-base leading-relaxed text-tintasuave">{servicio.bajada}</p>
            <ul>
              {servicio.incluye.map((item) => (
                <li key={item} className="border-t border-lineapapel py-2.5 text-[15px] leading-normal">
                  {item}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Seccion>
  )
}

function Seguridad() {
  const mitad = Math.ceil(SEGURIDAD_DE_EMPRESAS.length / 2)
  const columnas = [SEGURIDAD_DE_EMPRESAS.slice(0, mitad), SEGURIDAD_DE_EMPRESAS.slice(mitad)]
  return (
    <Seccion id="seguridad" titulo="Seguridad y continuidad" frase="Controles aplicados hoy en producción, no promesas.">
      <div className="mt-14 grid w-full max-w-5xl gap-3 text-left font-mono text-[12px] sm:text-sm md:grid-cols-2 md:gap-16">
        {columnas.map((filas, i) => (
          <div key={i} className="flex flex-col gap-3">
            {filas.map((fila) => (
              <Renglon key={fila.dato} dato={fila.dato} valor={fila.valor} />
            ))}
          </div>
        ))}
      </div>
    </Seccion>
  )
}

function Casos() {
  return (
    <Seccion id="casos" titulo="Casos" frase="Trabajo real, en producción, con resultados que se pueden verificar.">
      <div className="mt-14 grid w-full max-w-6xl text-left md:grid-cols-3">
        {CASOS_DE_EMPRESAS.map((caso, i) => (
          <article
            key={caso.titulo}
            className={`py-8 md:px-8 md:py-0 ${i ? 'border-t border-lineapapel md:border-l md:border-t-0' : ''}`}
          >
            <h3 className="text-[21px] font-medium leading-snug tracking-[-0.02em]">{caso.titulo}</h3>
            <p className="mt-5 text-sm font-medium">El desafío</p>
            <p className="mt-1 text-[15px] leading-relaxed text-tintasuave">{caso.desafio}</p>
            <p className="mt-4 text-sm font-medium">La solución</p>
            <p className="mt-1 text-[15px] leading-relaxed text-tintasuave">{caso.solucion}</p>
            {caso.resultados.map((resultado) => (
              <div key={resultado.dato} className="mt-4 border-t border-lineapapel pt-3">
                <p className="text-[13px] text-tintasuave">{resultado.dato}</p>
                <p className="mt-0.5 font-mono text-[15px] font-medium">{resultado.valor}</p>
              </div>
            ))}
          </article>
        ))}
      </div>
    </Seccion>
  )
}

function ComoTrabajamos() {
  return (
    <Seccion id="como-trabajamos" titulo="Cómo trabajamos" frase="Por etapas, con entregas que se pueden ver funcionando antes de seguir.">
      <ol className="mt-14 grid w-full max-w-6xl lg:grid-cols-5">
        {PASOS_DE_TRABAJO.map((paso, i) => (
          <li key={paso.titulo} className={`px-5 py-6 lg:py-0 ${i ? 'border-t border-lineapapel lg:border-l lg:border-t-0' : ''}`}>
            <p className="font-mono text-sm text-tintasuave">{i + 1}</p>
            <p className="mt-2 text-lg font-medium tracking-[-0.01em]">{paso.titulo}</p>
            <p className="mt-1.5 text-[15px] leading-normal text-tintasuave">{paso.detalle}</p>
          </li>
        ))}
      </ol>
    </Seccion>
  )
}

function Preguntas() {
  return (
    <Seccion id="preguntas" titulo="Preguntas frecuentes" frase="Lo que suelen preguntar las áreas de compras y de tecnología.">
      <div className="mt-12 grid w-full max-w-5xl text-left md:grid-cols-2 md:gap-x-16">
        {PREGUNTAS_DE_EMPRESAS.map((p) => (
          <div key={p.pregunta} className="border-t border-lineapapel py-6">
            <h3 className="text-lg font-medium tracking-[-0.01em]">{p.pregunta}</h3>
            <p className="mt-1.5 text-base leading-relaxed text-tintasuave">{p.respuesta}</p>
          </div>
        ))}
      </div>
    </Seccion>
  )
}

function Contacto() {
  return (
    <Seccion id="contacto" titulo={CIERRE_DE_EMPRESAS.titulo} frase={CIERRE_DE_EMPRESAS.bajada}>
      <div className="mt-8 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
        <a href={ENLACE_PARA_REUNION} className={botonAzul}>
          Agendar una reunión
        </a>
        <a href={`mailto:${CORREO_DE_SOPORTE}`} className={botonBorde}>
          {CORREO_DE_SOPORTE}
        </a>
      </div>
      <div className="mt-12 flex w-full max-w-[520px] flex-col gap-3 text-left font-mono text-[13px] sm:text-[15px]">
        <Renglon dato="Correo" valor={CORREO_DE_SOPORTE} />
        <Renglon dato="Responsable" valor={RESPONSABLE_DE_EMPRESAS} />
        <Renglon dato="Ubicación" valor={`${PROVEEDOR.domicilio}, Chile`} />
      </div>
      <footer className="mt-24 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 pb-14 text-sm text-tintaligera">
        <span>
          {PROVEEDOR.razonSocial} · RUT {PROVEEDOR.rut} · {PROVEEDOR.domicilio}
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
    </Seccion>
  )
}
