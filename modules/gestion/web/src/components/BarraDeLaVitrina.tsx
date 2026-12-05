import { useEffect, useRef, useState, type MouseEvent as EventoDelMouse, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { LO_QUE_TRAE_HIGESTIO, RUBROS_DE_LA_VITRINA, type CosaDelProducto } from '../lib/landing'
import { PAGINAS, rutasDelGrupo } from '../../servidor/metadatos.js'
import { CORREO_DE_SOPORTE, enlaceDeSoporte } from '../lib/soporte'
import { PROVEEDOR } from '../lib/textos-legales'

/**
 * LA BARRA Y EL PIE DE LA VITRINA, los mismos en la portada y en /restaurantes
 * (la "M5" del lienzo, 03-11-2026).
 *
 * Danilo pidió la barra ordenada: seis entradas fijas, en el mismo orden en
 * todas las páginas. En la portada las anclas bajan a su sección; en las otras
 * páginas llevan a la portada y a esa sección.
 */

const ANCHO = 'mx-auto w-full max-w-6xl px-6'

/** La marca de lo que estrena. Sin punto ni brillo: una palabra sobre celeste. */
export function Nuevo() {
  return (
    <span className="ml-2 inline-block rounded-full bg-[#e8f1fe] px-2 py-px align-[2px] text-xs font-semibold text-[#0058c2]">
      Nuevo
    </span>
  )
}

/**
 * EL NOMBRE CON SUS MARCAS ("Nuevo") PEGADAS A LA ÚLTIMA PALABRA.
 * En las columnas angostas del menú Producto la marca no cabía al lado y bajaba
 * sola a la línea siguiente, colgando debajo del nombre. Ahora, si no cabe,
 * baja junto con la última palabra: "Caja para el / computador Nuevo".
 */
export function NombreConMarcas({ nombre, children }: { nombre: string; children: ReactNode }) {
  const corte = nombre.lastIndexOf(' ') + 1
  return (
    <>
      {nombre.slice(0, corte)}
      <span className="whitespace-nowrap">
        {nombre.slice(corte)}
        {children}
      </span>
    </>
  )
}

export function Flecha() {
  return (
    <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  )
}

function Chevron({ abierto }: { abierto: boolean }) {
  return (
    <svg
      aria-hidden
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`ml-1 transition-transform ${abierto ? 'rotate-180' : ''}`}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  )
}

/**
 * Un ancla de la portada vista desde donde se está: `#precios` en la portada y
 * `/#precios` en las otras páginas.
 */
const anclaDeLaPortada = (id: string, enLaPortada: boolean) => (enLaPortada ? `#${id}` : `/#${id}`)

/** A dónde lleva una cosa del producto: su página si tiene, y si no, la página con todo lo que trae. */
const enlaceDeLaCosa = (cosa: CosaDelProducto) => cosa.enlace ?? '/producto'

/**
 * LOS RUBROS DEL MENÚ, en grupos (24-11-2026). HiGestio es un software de
 * gestión para pymes y cada rubro es una pyme: el restaurant entra acá, en
 * Gastronomía, con su propia página y su propio sistema. La distribuidora va
 * sin página todavía (espera la guía de despacho de la Res. 154) y lleva al
 * índice de rubros.
 */
const nombreDe = (ruta: string) => PAGINAS[ruta]?.nombre ?? ruta
const MENU_DE_RUBROS: { grupo: string; rubros: { nombre: string; a: string }[] }[] = [
  {
    grupo: 'Comercio de barrio',
    rubros: [
      { nombre: nombreDe('/software-para-minimarket'), a: '/software-para-minimarket' },
      { nombre: nombreDe('/sistema-para-botilleria'), a: '/sistema-para-botilleria' },
    ],
  },
  { grupo: 'Alimentos', rubros: [{ nombre: nombreDe('/sistema-para-panaderia'), a: '/sistema-para-panaderia' }] },
  { grupo: 'Mayorista', rubros: [{ nombre: RUBROS_DE_LA_VITRINA.find((r) => r.codigo === 'distribuidora')?.nombre ?? 'Distribuidora', a: '/rubros' }] },
  {
    grupo: 'Gastronomía',
    rubros: [
      { nombre: 'Restaurant', a: '/sistema-para-restaurantes' },
      { nombre: nombreDe('/sistema-para-cafeteria'), a: '/sistema-para-cafeteria' },
    ],
  },
]

/**
 * Un enlace de la vitrina. Las otras páginas van con `Link`; las anclas, con un
 * enlace común, también las de la portada vistas desde otra página (`/#precios`):
 * así el navegador carga la portada y baja solo a la sección, cosa que `Link`
 * no hace.
 */
export function Enlace({ a, className, onClick, children }: { a: string; className?: string; onClick?: () => void; children: ReactNode }) {
  if (a.startsWith('/') && !a.includes('#')) {
    return (
      <Link to={a} className={className} onClick={onClick}>
        {children}
      </Link>
    )
  }
  return (
    <a href={a} className={className} onClick={onClick}>
      {children}
    </a>
  )
}

/**
 * TOCAR EL LOGO EN LA PORTADA SUBE AL INICIO (pedido de Danilo, 03-11-2026).
 *
 * Ya se está en "/", así que un enlace a "/" no hacía nada: la página quedaba
 * donde estaba. Sube hasta arriba (suave, salvo que el sistema pida menos
 * movimiento: lo resuelve `html.vitrina` en index.css) y saca el `#precios` o
 * el ancla que hubiera de la dirección. Con Ctrl, Cmd o el botón del medio se
 * deja hacer al navegador: el que quiere abrirla en otra pestaña, la abre.
 */
function subirAlInicio(e: EventoDelMouse<HTMLAnchorElement>) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  e.preventDefault()
  window.scrollTo({ top: 0 })
  if (window.location.hash !== '') window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
}

/** El logo: en la portada sube al inicio; en las otras páginas lleva a la portada. */
function Logo({ enLaPortada, alTocar, className = '', perezoso = false }: { enLaPortada: boolean; alTocar?: () => void; className?: string; perezoso?: boolean }) {
  const imagen = (
    <img src="/marca/logo-barra.webp" alt="HiGestio" width={292} height={84} loading={perezoso ? 'lazy' : undefined} className="h-7 w-auto" />
  )
  if (!enLaPortada) {
    return (
      <Link to="/" className={className} onClick={alTocar}>
        {imagen}
      </Link>
    )
  }
  return (
    <a
      href="/"
      className={className}
      onClick={(e) => {
        alTocar?.()
        subirAlInicio(e)
      }}
    >
      {imagen}
    </a>
  )
}

/** Las seis entradas de la barra, en este orden y en ninguno otro. */
type Menu = 'producto' | 'rubros'
type Entrada = { nombre: string; menu: Menu } | { nombre: string; a: (enLaPortada: boolean) => string }
// Desde el 24-11-2026 cada entrada lleva a una página y no a una sección de
// la portada: Google no puede indexar una sección. El restaurant pasó a estar
// dentro de Rubros, y Ayuda al pie.
const ENTRADAS: Entrada[] = [
  { nombre: 'Producto', menu: 'producto' },
  { nombre: 'Rubros', menu: 'rubros' },
  { nombre: 'Precios', a: () => '/precios' },
  { nombre: 'Guías', a: () => '/guias' },
  { nombre: 'Convenios', a: () => '/convenios' },
  { nombre: 'Quiénes somos', a: () => '/quienes-somos' },
]

const entradaDeLaBarra =
  'inline-flex h-16 items-center px-3.5 text-[15px] font-medium transition-colors hover:text-acento lg:h-[72px]'

/** La entrada de la página en que se está lleva la raya debajo, como el menú abierto. */
const marcada = 'shadow-[inset_0_-2px_0_var(--color-tintacalida,#0a0a0b)]'

/**
 * LA BARRA, ORDENADA (la "M5", 03-11-2026).
 *
 * El logo, las seis entradas y las dos acciones, con el azul reservado para LA
 * acción. Producto y Rubros abren su menú al tocarlos; se cierra con Escape,
 * tocando afuera o eligiendo algo. En el teléfono las seis van en un solo menú
 * que se abre con el botón de la derecha.
 *
 * `entrar` y `accion` cambian según la página: en /restaurantes llevan al
 * sistema de restaurant, que vive aparte.
 */
export function BarraDeLaVitrina({
  enLaPortada,
  actual,
  entrar,
  accion,
}: {
  enLaPortada: boolean
  /** El nombre de la entrada de la página en que se está, para marcarla. */
  actual?: string
  entrar: string
  accion: { texto: string; a: string }
}) {
  const [abierto, setAbierto] = useState<Menu | null>(null)
  const [enElTelefono, setEnElTelefono] = useState(false)
  const barra = useRef<HTMLElement>(null)

  useEffect(() => {
    if (abierto === null && !enElTelefono) return
    const cerrar = () => {
      setAbierto(null)
      setEnElTelefono(false)
    }
    const conTecla = (e: KeyboardEvent) => e.key === 'Escape' && cerrar()
    const conToque = (e: MouseEvent) => {
      if (barra.current && !barra.current.contains(e.target as Node)) cerrar()
    }
    document.addEventListener('keydown', conTecla)
    document.addEventListener('mousedown', conToque)
    return () => {
      document.removeEventListener('keydown', conTecla)
      document.removeEventListener('mousedown', conToque)
    }
  }, [abierto, enElTelefono])

  const cerrar = () => {
    setAbierto(null)
    setEnElTelefono(false)
  }

  return (
    <header ref={barra} className="sticky top-0 z-30 border-b border-lineapapel bg-papel/95 backdrop-blur-md">
      <div className={`${ANCHO} flex h-16 items-center gap-6 lg:h-[72px]`}>
        {/* EL LOGO DE VERDAD, el "hi" azul con "gestio" al lado. */}
        <Logo enLaPortada={enLaPortada} alTocar={cerrar} className="shrink-0" />

        <nav aria-label="Principal" className="hidden flex-1 items-center lg:flex">
          {ENTRADAS.map((e) =>
            'menu' in e ? (
              <button
                key={e.nombre}
                type="button"
                aria-expanded={abierto === e.menu}
                aria-controls={`menu-${e.menu}`}
                onClick={() => setAbierto(abierto === e.menu ? null : e.menu)}
                className={`${entradaDeLaBarra} ${abierto === e.menu || (abierto === null && actual === e.nombre) ? marcada : ''}`}
              >
                {e.nombre}
                <Chevron abierto={abierto === e.menu} />
              </button>
            ) : (
              <Enlace
                key={e.nombre}
                a={e.a(enLaPortada)}
                className={`${entradaDeLaBarra} ${actual === e.nombre ? marcada : ''}`}
                onClick={cerrar}
              >
                {e.nombre}
              </Enlace>
            ),
          )}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <Enlace a={entrar} className="hidden px-3 py-2 text-[15px] font-medium hover:text-acento sm:inline-block">
            Entrar
          </Enlace>
          <Enlace
            a={accion.a}
            className="whitespace-nowrap rounded-full bg-acento px-5 py-2.5 text-sm font-semibold text-white transition-[filter] hover:brightness-110"
          >
            {accion.texto}
          </Enlace>
          <button
            type="button"
            aria-expanded={enElTelefono}
            aria-controls="menu-del-telefono"
            aria-label={enElTelefono ? 'Cerrar el menú' : 'Abrir el menú'}
            onClick={() => setEnElTelefono(!enElTelefono)}
            className="-mr-2 flex size-11 items-center justify-center lg:hidden"
          >
            <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              {enElTelefono ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
        </div>
      </div>

      {abierto === 'producto' && (
        <div id="menu-producto" className="absolute inset-x-0 top-full hidden lg:block">
          <div className={ANCHO}>
            <div className="rounded-b-2xl border border-t-0 border-lineapapel bg-papel px-9 pb-7 pt-8 shadow-[0_24px_48px_-24px_rgba(10,20,40,.25)]">
              <MapaDelProducto alAbrir={cerrar} />
              <div className="mt-6 flex items-center justify-between border-t border-lineapapel pt-5 text-[15px]">
                <span>
                  <strong className="font-bold">Caja para el computador</strong>
                  <Nuevo /> <span className="text-tintasuave">Windows y Mac, sigue vendiendo sin internet.</span>
                </span>
                <Link to="/producto" onClick={cerrar} className="inline-flex items-center gap-1.5 font-semibold text-acento">
                  Ver todo lo que trae <Flecha />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {abierto === 'rubros' && (
        <div id="menu-rubros" className="absolute inset-x-0 top-full hidden lg:block">
          <div className={ANCHO}>
            <div className="ml-[150px] w-[560px] rounded-b-2xl border border-t-0 border-lineapapel bg-papel px-8 pb-6 pt-7 shadow-[0_24px_48px_-24px_rgba(10,20,40,.25)]">
              <MapaDeRubros alAbrir={cerrar} />
              <div className="mt-5 border-t border-lineapapel pt-4 text-[15px]">
                <Link to="/rubros" onClick={cerrar} className="inline-flex items-center gap-1.5 font-semibold text-acento">
                  Ver todos los rubros <Flecha />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {enElTelefono && (
        <nav id="menu-del-telefono" aria-label="Principal" className="max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-lineapapel bg-papel lg:hidden">
          <div className={`${ANCHO} py-4`}>
            <details className="border-b border-lineapapel">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between text-base font-semibold">
                Producto <Chevron abierto={false} />
              </summary>
              <div className="pb-5">
                <MapaDelProducto alAbrir={cerrar} />
              </div>
            </details>
            <details className="border-b border-lineapapel">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between text-base font-semibold">
                Rubros <Chevron abierto={false} />
              </summary>
              <div className="pb-5">
                <MapaDeRubros alAbrir={cerrar} />
              </div>
            </details>
            {ENTRADAS.map((e) =>
              'a' in e ? (
                <Enlace key={e.nombre} a={e.a(enLaPortada)} onClick={cerrar} className="flex min-h-12 items-center border-b border-lineapapel text-base font-semibold">
                  {e.nombre}
                </Enlace>
              ) : null,
            )}
            <Enlace a={entrar} onClick={cerrar} className="flex min-h-12 items-center text-base font-semibold">
              Entrar
            </Enlace>
          </div>
        </nav>
      )}
    </header>
  )
}

/**
 * TODO LO QUE TRAE, en los grupos del sistema y con lo nuevo marcado. Es lo
 * que abre Producto en la barra; la sección de la portada dice lo mismo con
 * una línea más por cosa.
 */
function MapaDelProducto({ alAbrir }: { alAbrir: () => void }) {
  return (
    <div className="grid gap-x-7 gap-y-6 sm:grid-cols-2 lg:grid-cols-5">
      {LO_QUE_TRAE_HIGESTIO.map((grupo) => (
        <div key={grupo.titulo}>
          <p className="border-b-2 border-tintacalida pb-3 text-[15px] font-bold">{grupo.titulo}</p>
          <ul className="mt-1.5">
            {grupo.cosas.map((cosa) => (
              <li key={cosa.nombre}>
                <Enlace a={enlaceDeLaCosa(cosa)} onClick={alAbrir} className="block py-2 text-[15px] font-semibold hover:text-acento">
                  <NombreConMarcas nombre={cosa.nombre}>{cosa.nuevo === true && <Nuevo />}</NombreConMarcas>
                </Enlace>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

/** LOS RUBROS, en sus grupos: lo que abre Rubros en la barra y en el teléfono. */
function MapaDeRubros({ alAbrir }: { alAbrir: () => void }) {
  return (
    <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
      {MENU_DE_RUBROS.map((g) => (
        <div key={g.grupo}>
          <p className="border-b-2 border-tintacalida pb-2.5 text-[15px] font-bold">{g.grupo}</p>
          <ul className="mt-1.5">
            {g.rubros.map((r) => (
              <li key={r.nombre}>
                <Link to={r.a} onClick={alAbrir} className="block py-2 text-[15px] font-semibold hover:text-acento">
                  {r.nombre}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

/**
 * EL PIE, con el mismo orden de la barra: lo que trae en sus grupos, la
 * empresa y la ayuda. El correo va escrito entero: en el computador de un
 * local muchas veces no hay programa de correo, y la dirección igual tiene que
 * poder leerse para escribirla a mano.
 */
export function PieDeLaVitrina({ enLaPortada }: { enLaPortada: boolean }) {
  const ancla = (id: string) => anclaDeLaPortada(id, enLaPortada)
  const conNombre = (ruta: string) => ({ texto: PAGINAS[ruta]?.nombre ?? ruta, a: ruta })
  // EL PIE ES EL MAPA DEL SITIO (24-11-2026): cada página enlazada desde todas
  // las demás, que es lo que le dice a Google que existen y que importan.
  type Grupo = { titulo: string; enlaces: { texto: string; a: string }[] }
  // Cada columna lleva uno o dos grupos. Las herramientas van debajo de las
  // guías: con una columna más, a 1024 px cada una quedaba de 96 px y los
  // nombres se partían en tres líneas.
  const columnas: Grupo[][] = [
    [
      {
        titulo: 'Producto',
        enlaces: [...rutasDelGrupo('funciones').slice(0, 9).map(conNombre), { texto: 'Todo lo que trae', a: '/producto' }],
      },
    ],
    [
      {
        titulo: 'Rubros',
        enlaces: [...MENU_DE_RUBROS.flatMap((g) => g.rubros).map((r) => ({ texto: r.nombre, a: r.a })).filter((r) => r.a !== '/rubros'), { texto: 'Todos los rubros', a: '/rubros' }],
      },
    ],
    [
      {
        titulo: 'Guías del SII',
        enlaces: [...rutasDelGrupo('guias').map(conNombre), { texto: 'Todas las guías', a: '/guias' }],
      },
      {
        titulo: 'Herramientas gratis',
        enlaces: [...rutasDelGrupo('herramientas').map(conNombre), { texto: 'Todas las herramientas', a: '/herramientas' }],
      },
    ],
    [
      {
        titulo: 'Empresa',
        enlaces: [
          { texto: 'Precios', a: '/precios' },
          { texto: 'Quiénes somos', a: '/quienes-somos' },
          { texto: 'Convenios', a: '/convenios' },
          { texto: 'Para empresas', a: '/empresas' },
          { texto: 'Descargar la caja', a: '/descargar' },
        ],
      },
    ],
  ]
  return (
    <footer className="border-t border-lineapapel pb-10 pt-14">
      <div className={`${ANCHO} grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.3fr_repeat(5,1fr)] lg:gap-8`}>
        <div>
          <Logo enLaPortada={enLaPortada} className="inline-block" perezoso />
          <p className="mt-4 max-w-[230px] text-sm leading-relaxed text-tintasuave">
            El software de gestión integral para pymes, con boleta electrónica directa al SII.
          </p>
        </div>
        {columnas.map((grupos) => (
          <div key={grupos[0].titulo} className="flex flex-col gap-9">
            {grupos.map((col) => (
              <div key={col.titulo}>
                <p className="text-sm font-bold">{col.titulo}</p>
                <ul className="mt-1">
                  {col.enlaces.map((e) => (
                    <li key={e.texto} className="mt-2.5">
                      <Enlace a={e.a} className="text-sm text-tintasuave hover:text-tintacalida">
                        {e.texto}
                      </Enlace>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ))}
        <div>
          <p className="text-sm font-bold">Ayuda</p>
          <ul className="mt-1 text-sm">
            <li className="mt-2.5">
              <a href={enlaceDeSoporte()} className="font-medium hover:text-acento">
                {CORREO_DE_SOPORTE}
              </a>
            </li>
            <li className="mt-2.5">
              <a href={ancla('preguntas')} className="text-tintasuave hover:text-tintacalida">
                Preguntas frecuentes
              </a>
            </li>
            <li className="mt-2.5">
              <Link to="/login" className="text-tintasuave hover:text-tintacalida">
                Entrar a mi negocio
              </Link>
            </li>
          </ul>
        </div>
      </div>
      <div className={`${ANCHO} mt-12 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-lineapapel pt-6 text-sm text-tintaligera`}>
        <span>
          {PROVEEDOR.razonSocial} · {PROVEEDOR.domicilio}
        </span>
        <span>Hecho en Chile para el comercio chileno</span>
        <Link to="/terminos" className="hover:text-tintacalida sm:ml-auto">
          Términos y condiciones
        </Link>
        <Link to="/privacidad" className="hover:text-tintacalida">
          Política de privacidad
        </Link>
      </div>
    </footer>
  )
}
