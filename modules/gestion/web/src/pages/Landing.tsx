import { useEffect, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Aparece } from '../components/Aparece'
import { BarraDeLaVitrina, Flecha, NombreConMarcas, Nuevo, PieDeLaVitrina } from '../components/BarraDeLaVitrina'
import { Papel } from '../components/vitrina'
import { VideoDelSistema } from '../components/PaginaDeContenido'
import { SeccionDePrecios, enlaceDeLaVitrina } from '../components/ListaDePrecios'
import { Logo } from '../components/Instituciones'
import {
  DIAS_DE_PRUEBA,
  EQUIPOS_DE_LA_VITRINA,
  LO_NUEVO,
  LO_QUE_TRAE_HIGESTIO,
  enlaceAlRegistro,
  ORGANIZACIONES_DE_LA_VITRINA,
  QUIENES_SOMOS,
  RUBROS_DE_LA_VITRINA,
  UN_DIA_CON_HIGESTIO,
} from '../lib/landing'
import { CORREO_DE_SOPORTE, enlaceDeSoporte } from '../lib/soporte'
import { DIAS_DE_GRACIA, PROVEEDOR } from '../lib/textos-legales'
import { PAGINAS, TITULO_DEL_CASCARON } from '../../servidor/metadatos.js'
import { ANCHO_EN_PANTALLA_MEDIA_COLUMNA, versionesDeLaFoto } from '../lib/imagenes-de-la-vitrina'

/**
 * LA VITRINA: higestio.com para quien todavía no es cliente.
 *
 * Vive adentro de la misma aplicación y no en un sitio aparte. Eso no es
 * pereza: la vitrina promete cosas que el sistema hace, y cuando están en dos
 * lugares distintos la vitrina siempre termina prometiendo una versión que ya
 * no existe. Acá los precios, los rubros y los días de prueba salen del mismo
 * archivo que usa el alta.
 *
 * Se carga aparte del resto (`lazy` en App), así que el cajero que abre el
 * mostrador en la tablet no baja ni un byte de esto.
 *
 * CÓMO SE VE, Y POR QUÉ (la "M5" del lienzo de mockups, elegida por Danilo el
 * 03-11-2026, con la estructura de Bsale y la paleta de siempre):
 * - "Le faltaba orden en general": cada sección con el mismo esquema, el
 *   título a la izquierda, una frase y lo que se muestra, con las mismas
 *   medidas. Los precios siguen al centro: son una lista de pizarra.
 * - "El nav bar hay que ordenarlo": seis entradas en orden fijo. Producto abre
 *   todo lo que trae en los grupos del sistema; Rubros, los cuatro rubros.
 * - "Tiene que estar todo lo nuevo a la vista": una franja arriba de todo, la
 *   sección Lo nuevo bajo la portada y la marca "Nuevo" en lo que estrena.
 * - El restaurant va en su propia página (/restaurantes), no acá.
 * - La letra es Plus Jakarta Sans, como /restaurantes: Danilo pidió otra letra
 *   que la de siempre. El resto de la vitrina sigue en Geist.
 * - Sin cifras inventadas ni testimonios mientras no haya reales.
 * - TODA LA PÁGINA ES BLANCA, y las secciones se separan con una raya fina.
 *
 * EL PARAGUAS DE PYMES (24-11-2026): HiGestio se presenta como un software de
 * gestión integral para pymes, y la portada lleva esa búsqueda. Cada cosa que
 * trae y cada rubro enlaza a su propia página (`lib/vitrina/`), que es lo que
 * gana las búsquedas chicas. "Cómo se usa en el día" pasó a videos del
 * sistema andando, para que se entienda mirando, y se sumó la sección de
 * convenios para incubadoras, universidades y gremios.
 */
export function Landing() {
  useEffect(() => {
    // El mismo título que el servidor pone en el HTML (`servidor/metadatos.js`):
    // Google lee la página antes y después del JavaScript, y tiene que ver lo
    // mismo. Al irse vuelve al del cascarón, y no al que había: el que había
    // es este mismo, y se quedaría en la pestaña del que entra al sistema.
    document.title = PAGINAS['/'].titulo
    // El sistema vive en una pantalla que no scrollea; esta página sí. Ver la
    // regla `html.vitrina` en `index.css`.
    document.documentElement.classList.add('vitrina')
    // DESDE OTRA PÁGINA CON UN ANCLA (/#precios, desde la barra de
    // /restaurantes): la sección no existía cuando el navegador quiso bajar,
    // así que se baja acá, de una y sin animación.
    const ancla = window.location.hash.slice(1)
    if (ancla !== '') document.getElementById(ancla)?.scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior })
    return () => {
      document.title = TITULO_DEL_CASCARON
      document.documentElement.classList.remove('vitrina')
    }
  }, [])

  return (
    <div className="letra-jakarta min-h-full overflow-x-clip bg-papel text-tintacalida">
      <Aviso />
      <BarraDeLaVitrina enLaPortada entrar="/login" accion={{ texto: 'Prueba gratis', a: enlaceAlRegistro() }} />
      <main>
        <Heroe />
        <Respaldo />
        <LoNuevo />
        <TodoLoQueTrae />
        <ComoSeUsa />
        <Rubros />
        <Equipos />
        <SeccionDePrecios rubro={null} />
        <QuienesSomos />
        <Convenios />
        <Preguntas />
        <Cierre />
      </main>
      <PieDeLaVitrina enLaPortada />
    </div>
  )
}

/*
 * LAS MEDIDAS DE TODA LA PÁGINA. Una sola de cada cosa es lo que hace que se
 * lea ordenada: el mismo ancho, el mismo título, la misma frase debajo y el
 * mismo aire entre secciones.
 */
const ANCHO = 'mx-auto w-full max-w-6xl px-6'
const SECCION = 'scroll-mt-20 border-t border-lineapapel py-16 lg:py-20'
const TITULO = 'text-[2.1rem] font-bold leading-[1.05] tracking-[-0.035em] text-balance sm:text-[2.75rem]'
const BAJADA = 'mt-4 max-w-xl text-lg leading-relaxed text-tintasuave text-pretty'

const botonAzul =
  'inline-flex min-h-12 items-center justify-center whitespace-nowrap rounded-full bg-acento px-7 text-[15px] font-semibold text-white transition-[filter] hover:brightness-110'
const botonBorde =
  'inline-flex min-h-12 items-center justify-center whitespace-nowrap rounded-full border border-tintacalida px-7 text-[15px] font-semibold transition-colors hover:bg-tintacalida hover:text-papel'

const LETRA_CHICA = 'Sin tarjeta · sin permanencia · en el computador, la tablet o el celular'

/** El titular de una sección, a la izquierda, con su frase si lleva. */
function Titular({ titulo, bajada }: { titulo: string; bajada?: string }) {
  return (
    <>
      <h2 className={TITULO}>{titulo}</h2>
      {bajada !== undefined && <p className={BAJADA}>{bajada}</p>}
    </>
  )
}

/**
 * LA FRANJA DE LO NUEVO, arriba de todo: lo primero que se lee es lo último
 * que salió. Lleva a /descargar.
 */
function Aviso() {
  return (
    <div className="bg-[#e8f1fe] px-6 py-2.5 text-center text-sm text-tintacalida">
      <strong className="font-bold">Nuevo:</strong> la caja para Windows y Mac, que sigue vendiendo sin internet.{' '}
      <Link to="/descargar" className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-[#0058c2] hover:underline">
        Descárgala <Flecha />
      </Link>
    </div>
  )
}

/**
 * LA PORTADA, COMO BSALE: el texto a la izquierda y la pantalla de verdad a la
 * derecha, con la boleta que sale al cobrar. En el teléfono va la boleta sola:
 * la pantalla del computador ahí no se lee, y no se le gastan datos en ella.
 */
function Heroe() {
  return (
    <section className={`${ANCHO} grid items-center gap-12 pb-16 pt-12 lg:grid-cols-[1fr_1.12fr] lg:gap-14 lg:pb-20 lg:pt-16`}>
      <div>
        <h1 className="carga text-[2.6rem] font-bold leading-[1.04] tracking-[-0.04em] text-balance sm:text-[3.5rem]">
          El software de gestión integral para tu pyme.
        </h1>
        <p className="carga mt-6 max-w-xl text-lg leading-relaxed text-tintasuave sm:text-[19px]" style={{ animationDelay: '100ms' }}>
          Vendes y la boleta sale al SII, y llevas el stock, las compras, el fiado y la caja en el mismo sistema. Para almacenes, minimarkets, botillerías, panaderías y distribuidoras.
        </p>
        <div className="carga mt-8 flex flex-col gap-3 sm:flex-row" style={{ animationDelay: '180ms' }}>
          {/* La animación del minimarket es una página aparte, no una ruta de
              la app: por eso `a` y no `Link`. "Prueba gratis" sigue arriba, en
              la barra, y al final de la portada. */}
          <a href={UN_DIA_CON_HIGESTIO} className={`${botonAzul} gap-2.5`}>
            <svg aria-hidden width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
              <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z" />
            </svg>
            Mira un día con HiGestio
          </a>
          <a href="#producto" className={botonBorde}>
            Ver todo lo que trae
          </a>
        </div>
        <p className="carga mt-4 text-sm text-tintasuave" style={{ animationDelay: '240ms' }}>
          {LETRA_CHICA}
        </p>
      </div>

      <div className="carga relative" style={{ animationDelay: '320ms' }}>
        <div className="hidden pb-10 pl-10 md:block">
          <figure className="pantalla">
            {/* La dirección del negocio y nada más: cada local tiene la suya. */}
            <div className="border-b border-navy/10 px-4 py-2 text-left font-mono text-xs text-tintaligera">elsol.higestio.com</div>
            <img
              src="/vitrina/mostrador.webp"
              srcSet={versionesDeLaFoto('/vitrina/mostrador.webp', 2560)}
              sizes={ANCHO_EN_PANTALLA_MEDIA_COLUMNA}
              alt="La pantalla de venta: lo más vendido a un toque, marraqueta y huevos en la cuenta y el botón Cobrar con boleta"
              width={2560}
              height={1664}
              fetchPriority="high"
              className="block h-auto w-full"
            />
          </figure>
        </div>
        <div className="mx-auto w-[12.5rem] md:absolute md:-bottom-6 md:-left-2 md:mx-0 md:w-[9.5rem]">
          <Papel>
            <img src="/vitrina/ticket.webp" alt={ALT_DE_LA_BOLETA} width={604} height={782} className="block h-auto w-full" />
          </Papel>
        </div>
      </div>
    </section>
  )
}

const ALT_DE_LA_BOLETA =
  'Una boleta electrónica impresa: el negocio, su RUT, marraqueta y huevos, el neto, el IVA, el total de $5.680 y Verifique en www.sii.cl'

/**
 * QUIÉNES NOS ACOMPAÑAN, quietos y en una fila, bajo la portada. Sin cifras
 * (Danilo las sacó el 03-11-2026) y sin la franja que desfilaba: con tres
 * instituciones, una fila quieta se ve completa.
 *
 * Si la lista está vacía la sección no existe: una franja de logos sin logos se
 * ve como un error del sitio.
 */
function Respaldo() {
  if (ORGANIZACIONES_DE_LA_VITRINA.length === 0) return null
  return (
    <section className="border-t border-lineapapel py-12 text-center">
      <div className={ANCHO}>
        <p className="text-[15px] text-tintasuave">Nos acompañan</p>
        <ul className="mt-6 flex flex-wrap items-center justify-center gap-x-10 gap-y-5">
          {ORGANIZACIONES_DE_LA_VITRINA.map((org) => (
            <li key={org.nombre}>
              <Logo organizacion={org} leible />
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/**
 * LO NUEVO, a la vista apenas se baja de la portada (03-11-2026). La lista sale
 * de `LO_NUEVO`, y al lado, la caja instalada con su botón para bajarla.
 */
function LoNuevo() {
  return (
    <section id="nuevo" className={SECCION}>
      <div className={`${ANCHO} grid items-start gap-12 lg:grid-cols-[1fr_1.1fr] lg:gap-14`}>
        <Aparece>
          <Titular titulo="Lo nuevo en Higestio." bajada="Lo último que salió, para vender más rápido y sin depender de internet." />
          <ul className="mt-7 border-b border-lineapapel">
            {LO_NUEVO.map((n) => (
              <li key={n.titulo} className="border-t border-lineapapel py-3.5 leading-normal">
                <strong className="text-[17px] font-bold">{n.titulo}</strong> <span className="text-base text-tintasuave">{n.texto}</span>
              </li>
            ))}
          </ul>
        </Aparece>
        <Aparece retraso={120} className="lg:pt-2">
          <figure className="pantalla">
            <img
              src="/vitrina/caja-instalada.webp"
              srcSet={versionesDeLaFoto('/vitrina/caja-instalada.webp', 1600)}
              sizes={ANCHO_EN_PANTALLA_MEDIA_COLUMNA}
              alt="La caja para el computador: un minimarket en línea, ocho productos en la cuenta, el total y el botón Cobrar"
              width={1600}
              height={900}
              loading="lazy"
              className="block h-auto w-full"
            />
          </figure>
          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Link to="/descargar" className={botonAzul}>
              Descargar la caja
            </Link>
            <span className="text-sm text-tintasuave">Para Windows y Mac</span>
          </div>
        </Aparece>
      </div>
    </section>
  )
}

/**
 * TODO LO QUE TRAE, en los mismos grupos del menú Producto y del sistema. Es
 * la respuesta a "¿y hace tal cosa?" sin tener que registrarse para saberlo.
 */
function TodoLoQueTrae() {
  return (
    <section id="producto" className={SECCION}>
      <div className={ANCHO}>
        <Aparece>
          <Titular titulo="Todo lo que trae Higestio." bajada="Ordenado igual que en el sistema. Enciendes solo lo que usa tu negocio." />
        </Aparece>
        <Aparece retraso={100} className="mt-10 grid gap-x-7 gap-y-10 sm:grid-cols-2 lg:grid-cols-5">
          {LO_QUE_TRAE_HIGESTIO.map((grupo) => (
            <div key={grupo.titulo}>
              <h3 className="border-b-2 border-tintacalida pb-3 text-[15px] font-bold">{grupo.titulo}</h3>
              <ul>
                {grupo.cosas.map((cosa) => (
                  <li key={cosa.nombre} className="border-b border-lineapapel py-3">
                    <Link to={cosa.enlace ?? '/producto'} className="text-[15px] font-semibold hover:text-acento">
                      <NombreConMarcas nombre={cosa.nombre}>
                        {cosa.nuevo === true && <Nuevo />}
                      </NombreConMarcas>
                    </Link>
                    <span className="mt-0.5 block text-sm leading-snug text-tintasuave">{cosa.que}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Aparece>
        {/* LO QUE NO HACE, dicho al lado de lo que hace: "integral" es el día
            entero del negocio, no un ERP. La contabilidad sigue con el contador. */}
        <Aparece retraso={150} className="mt-10 flex flex-col gap-3 border-t border-lineapapel pt-6 text-[15px] sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-2xl text-tintasuave">
            HiGestio no lleva la contabilidad ni los sueldos: le deja a tu contador los libros del mes listos para bajar.{' '}
            <Link to="/para-tu-contador" className="font-semibold text-tintacalida hover:text-acento">
              Qué le dejamos
            </Link>
          </p>
          <Link to="/producto" className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-acento hover:underline">
            Ver todo lo que trae <Flecha />
          </Link>
        </Aparece>
      </div>
    </section>
  )
}

/** Los renglones de una fila de "cómo se usa": raya fina, sin tildes. */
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

/**
 * CÓMO SE USA EN EL DÍA: tres filas que alternan el texto y el sistema, como
 * los beneficios de Bsale. La boleta, el stock y el cierre, cada uno con un
 * video corto del sistema andando de verdad (24-11-2026, antes eran fotos):
 * se entiende mirando, sin leer. Cada fila lleva a la página de su función.
 */
function ComoSeUsa() {
  const filas: { titulo: string; texto: string; cosas: string[]; pagina: string; visual: ReactNode }[] = [
    {
      titulo: 'Cobras y la boleta sale al SII.',
      texto: 'Firmada con tu certificado digital, en el papel de siempre. La ves con su estado en Mis ventas.',
      cosas: ['Factura, notas de crédito y débito, y guías', 'Si el SII no la acepta, la corriges y la reenvías', 'Si nunca has emitido, el trámite lo hacemos contigo'],
      pagina: '/boleta-y-factura-electronica',
      visual: <VideoDelSistema codigo="vender-con-boleta" />,
    },
    {
      titulo: 'Vendes y sabes qué reponer.',
      texto: 'Cada venta descuenta del stock y te avisa lo que se está acabando.',
      cosas: ['Las compras al proveedor suben el stock', 'Cuentas el inventario de a un estante', 'Cambias el precio de muchos productos de una'],
      pagina: '/control-de-stock',
      visual: <VideoDelSistema codigo="stock-y-compras" />,
    },
    {
      titulo: 'El fiado y la caja, cuadrados.',
      texto: 'Cada vecino con su cuenta y un tope. Al cierre cuentas la plata una vez: el sistema ya sabe cuánto debería haber.',
      cosas: ['El fiado con lo que debe cada cliente', 'El cierre de cada turno, con la máquina de tarjetas', 'Los libros listos para tu contador'],
      pagina: '/caja-y-gastos',
      visual: <VideoDelSistema codigo="cierre-de-caja" />,
    },
  ]
  return (
    <section id="como-se-usa" className={SECCION}>
      <div className={ANCHO}>
        <Aparece>
          <Titular titulo="Cómo se usa en el día." bajada="Del primer cliente de la mañana al cierre de caja." />
        </Aparece>
        <div className="mt-6 border-b border-lineapapel">
          {filas.map((f, i) => (
            <Aparece key={f.titulo} className="grid items-center gap-10 border-t border-lineapapel py-12 lg:grid-cols-2 lg:gap-16">
              <div className={i % 2 === 1 ? 'lg:order-2' : ''}>
                <h3 className="text-[1.75rem] font-bold leading-tight tracking-[-0.03em] sm:text-[2.1rem]">{f.titulo}</h3>
                <p className="mt-3 text-[17px] leading-relaxed text-tintasuave">{f.texto}</p>
                <Renglones cosas={f.cosas} />
                <Link to={f.pagina} className="mt-5 inline-flex items-center gap-1.5 text-[15px] font-semibold text-acento hover:underline">
                  Ver cómo funciona <Flecha />
                </Link>
              </div>
              <div className={i % 2 === 1 ? 'lg:order-1' : ''}>{f.visual}</div>
            </Aparece>
          ))}
        </div>
      </div>
    </section>
  )
}

/**
 * LOS RUBROS, LOS CUATRO A LA VISTA (la "M5", 03-11-2026). Ya no giran solos:
 * en columnas se ven todos de una, y cada uno lleva su botón para probarlo con
 * lo suyo encendido. El restaurant no está: tiene su propia página.
 */
function Rubros() {
  return (
    <section id="rubros" className={SECCION}>
      <div className={ANCHO}>
        <Aparece>
          <Titular titulo="Para tu rubro." bajada="Todo lo de tu negocio viene encendido." />
        </Aparece>
        <Aparece retraso={100} className="mt-10 grid gap-x-7 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
          {RUBROS_DE_LA_VITRINA.map((r) => (
            <div key={r.codigo} id={`rubro-${r.codigo}`} className="flex flex-col border-t-2 border-tintacalida pt-5">
              <h3 className="text-xl font-bold leading-tight tracking-[-0.02em] lg:min-h-[3.25rem]">
                {r.pagina !== undefined ? (
                  <Link to={r.pagina} className="hover:text-acento">
                    {r.nombre}
                  </Link>
                ) : (
                  r.nombre
                )}
              </h3>
              <p className="mt-2 text-[15px] leading-relaxed text-tintasuave">{r.dolor}</p>
              <ul className="mt-4 border-b border-lineapapel text-[15px] leading-snug">
                {r.trae.map((cosa) => (
                  <li key={cosa} className="border-t border-lineapapel py-2.5">
                    {cosa}
                  </li>
                ))}
              </ul>
              <div className="mt-auto pt-6">
                <Link
                  to={enlaceAlRegistro({ rubro: r.codigo })}
                  className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-acento hover:underline"
                >
                  Probar {DIAS_DE_PRUEBA} días gratis <Flecha />
                </Link>
              </div>
            </div>
          ))}
        </Aparece>
        {/* El restaurant y la cafetería no se ofrecen acá (son otro sistema),
            pero quien los busca tiene que encontrar la puerta. */}
        <p className="mt-12 border-t border-lineapapel pt-6 text-[15px] text-tintasuave">
          ¿Tienes un restaurant o una cafetería? Tienen su propio sistema, del mismo equipo.{' '}
          <Link to="/sistema-para-restaurantes" className="inline-flex items-center gap-1 font-semibold text-acento hover:underline">
            Ver el sistema para restaurantes <Flecha />
          </Link>
        </p>
      </div>
    </section>
  )
}

/** Los íconos de los equipos, en el orden de `EQUIPOS_DE_LA_VITRINA`. */
const ICONOS_DE_EQUIPOS = [
  'M3 5v14M7 5v14M10 5v14M14 5v14M17 5v14M21 5v14',
  'M6 9V3h12v6M6 18H4v-7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7h-2M6 14h12v7H6z',
  'M12 3v4M5 7h14M7 7l-3 8h6zM17 7l-3 8h6zM4 15a3 3 0 0 0 6 0M14 15a3 3 0 0 0 6 0M8 21h8',
  'M3 6h18v12H3zM3 10h18M7 15h4',
  'M3 4h18v12H3zM8 20h8M12 16v4',
  'M12 4v11M7 10l5 5 5-5M5 20h14',
]

function Equipos() {
  return (
    <section id="equipos" className={SECCION}>
      <div className={`${ANCHO} grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16`}>
        <Aparece>
          <Titular titulo="Funciona con lo que ya tienes." />
        </Aparece>
        <Aparece retraso={100}>
          <ul className="grid border-b border-lineapapel sm:grid-cols-2 sm:gap-x-10">
            {EQUIPOS_DE_LA_VITRINA.map((e, i) => (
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
        </Aparece>
      </div>
    </section>
  )
}

/** QUIÉNES SOMOS, corto y sin fundadores (Danilo los sacó el 02-11-2026). */
function QuienesSomos() {
  return (
    <section id="nosotros" className={SECCION}>
      <div className={`${ANCHO} grid gap-8 lg:grid-cols-[1fr_2fr] lg:gap-16`}>
        <Aparece>
          <Titular titulo="Quiénes somos." />
        </Aparece>
        <Aparece retraso={100}>
          <p className="text-[1.3rem] leading-snug tracking-[-0.01em] text-balance sm:text-[1.4rem]">{QUIENES_SOMOS[0]}</p>
          <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-tintasuave">{QUIENES_SOMOS[1]}</p>
          <p className="mt-5 text-sm text-tintasuave">
            {PROVEEDOR.razonSocial} · {PROVEEDOR.domicilio}
          </p>
          <Link to="/quienes-somos" className="mt-4 inline-flex items-center gap-1.5 text-[15px] font-semibold text-acento hover:underline">
            Más de nosotros <Flecha />
          </Link>
        </Aparece>
      </div>
    </section>
  )
}

/**
 * CONVENIOS (24-11-2026, pedido de Danilo): para quien acompaña a muchos
 * negocios a la vez. Lo que se ofrece es lo que él eligió: capacitar a la red
 * y la puesta en marcha de cada negocio. Lo demás está en /convenios.
 */
function Convenios() {
  return (
    <section id="convenios" className={SECCION}>
      <div className={`${ANCHO} grid gap-8 lg:grid-cols-[1fr_2fr] lg:gap-16`}>
        <Aparece>
          <Titular titulo="Convenios para incubadoras, universidades y gremios." />
        </Aparece>
        <Aparece retraso={100}>
          <p className="text-[1.3rem] leading-snug tracking-[-0.01em] text-balance sm:text-[1.4rem]">
            Si acompañas a negocios, armemos un convenio: capacitamos a tu red y acompañamos a cada negocio en la puesta en marcha.
          </p>
          <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-tintasuave">
            Subimos su catálogo, dejamos la impresora andando y, si nunca ha emitido, hacemos con él el trámite del SII. Para incubadoras, universidades, gremios, municipios y contadores.
          </p>
          <Link to="/convenios" className={`${botonBorde} mt-7`}>
            Ver los convenios
          </Link>
        </Aparece>
      </div>
    </section>
  )
}

/**
 * LAS PREGUNTAS DE ANTES DE REGISTRARSE, con la respuesta que da el sistema.
 *
 * Cada respuesta se puede comprobar adentro, y ninguna es la versión linda de
 * la verdad. Las que tocan los términos (qué pasa al vencer, cuántos días de
 * gracia) usan los mismos números que ellos, importados y no copiados, para
 * que no puedan contradecirse.
 *
 * TODAS A LA VISTA, sin acordeón (la "F2" del lienzo, 19-09-2026): quien llega
 * con una duda no tiene que adivinar cuál de los títulos la contesta.
 *
 * Internet y la instalación se reescribieron el 03-11-2026: desde la caja para
 * el computador, la respuesta ya no es un "no" a secas.
 */
const PREGUNTAS: { pregunta: string; respuesta: string }[] = [
  {
    pregunta: '¿Tengo que instalar algo?',
    respuesta:
      'No. Anda en el navegador del computador, el notebook o la tablet que ya tienes, y entras con tu usuario y tu clave desde cualquier equipo. Si quieres, también está la caja para Windows y Mac, que se instala en el computador del mostrador.',
  },
  {
    pregunta: '¿Funciona sin internet?',
    respuesta:
      'En el navegador necesita internet. La caja para Windows y Mac sigue vendiendo si se corta, y sube las ventas sola cuando vuelve la conexión.',
  },
  {
    pregunta: '¿Qué necesito para emitir boletas?',
    respuesta:
      'Tu certificado digital y tus folios del SII. Adentro te decimos dónde comprar el certificado y cómo pedir los folios, con el enlace a la página exacta. Si tu negocio nunca ha emitido con otro sistema, el SII pide un trámite antes de empezar y lo hacemos contigo.',
  },
  {
    pregunta: `¿Qué pasa cuando terminan los ${DIAS_DE_PRUEBA} días de prueba?`,
    respuesta: `Activas tu plan y sigues igual, con todo lo que cargaste. Si no lo activas, tienes ${DIAS_DE_GRACIA} días más en que todo funciona, y después tu negocio queda en modo consulta: entras, miras y bajas tus datos, pero no vendes hasta activarlo. Vencer el plan no borra nada.`,
  },
  {
    pregunta: '¿Hay contrato o permanencia?',
    respuesta:
      'No. Pagas mes a mes y lo dejas cuando quieras, desde Configuración, en la pestaña Plan y locales. No se te vuelve a cobrar.',
  },
  {
    pregunta: '¿Los datos son míos?',
    respuesta:
      'Sí. Tus ventas, tu stock y tus reportes se bajan a Excel desde sus pantallas, cuando quieras y sin pedirle permiso a nadie. También si decides irte.',
  },
  {
    pregunta: '¿Me sirven mi lector de códigos y mi impresora?',
    respuesta:
      'El lector de códigos de barras se enchufa y funciona: pasas el producto y entra a la cuenta. La boleta está hecha para la impresora térmica de 80 mm, la que tiene casi cualquier almacén.',
  },
]

function Preguntas() {
  return (
    <section id="preguntas" className={SECCION}>
      <div className={`${ANCHO} grid gap-8 lg:grid-cols-[1fr_2fr] lg:gap-16`}>
        <Aparece>
          <Titular titulo="Preguntas frecuentes." />
          <p className="mt-5 text-base leading-relaxed text-tintasuave">
            ¿Otra pregunta? Escríbenos a{' '}
            <a href={enlaceDeSoporte({ asunto: 'Una pregunta antes de empezar con HiGestio' })} className={enlaceDeLaVitrina}>
              {CORREO_DE_SOPORTE}
            </a>{' '}
            y te contesta una persona.
          </p>
        </Aparece>
        <Aparece retraso={100} className="border-t border-lineapapel">
          {PREGUNTAS.map((p, i) => (
            <div key={p.pregunta} className={`py-5 ${i === PREGUNTAS.length - 1 ? '' : 'border-b border-lineapapel'}`}>
              <h3 className="text-lg font-semibold leading-snug tracking-[-0.01em]">{p.pregunta}</h3>
              <p className="mt-2 text-base leading-relaxed text-tintasuave">{p.respuesta}</p>
            </div>
          ))}
        </Aparece>
      </div>
    </section>
  )
}

/**
 * LO QUE CUESTA EMPEZAR HOY, en el cierre, en una línea. Los días salen de la
 * constante, no escritos a mano, para que no se despeguen del sistema.
 */
const CONDICIONES_DE_LA_PRUEBA = [`${DIAS_DE_PRUEBA} días gratis`, 'sin tarjeta', 'sin instalación', 'sin permanencia']

/**
 * EL CIERRE: la invitación a la izquierda y el botón a la derecha. El que llegó
 * hasta acá ya leyó todo: no hay que convencerlo de nada más, solo darle el
 * botón a mano.
 */
function Cierre() {
  return (
    <section className={SECCION}>
      <div className={`${ANCHO} flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between`}>
        <Aparece>
          <h2 className={`${TITULO} max-w-[18ch]`}>Tu próxima boleta puede salir de Higestio.</h2>
          <p className="mt-4 text-base text-tintasuave">{CONDICIONES_DE_LA_PRUEBA.join(' · ')}</p>
        </Aparece>
        <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
          <Link to={enlaceAlRegistro()} className={botonAzul}>
            Crear mi negocio
          </Link>
          <a href={enlaceDeSoporte({ asunto: 'Una pregunta antes de empezar con HiGestio' })} className={botonBorde}>
            Escríbenos
          </a>
        </div>
      </div>
    </section>
  )
}
