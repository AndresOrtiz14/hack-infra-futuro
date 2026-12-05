import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { tokens } from '../api/client'
import { useAuth } from '../lib/auth'
import { TERMINOS_POR_DEFECTO, useTerminos } from '../lib/terminologia'
import { puedeVer } from '../lib/permisos'
import { perfilDelUsuario } from '../lib/perfiles-de-usuario'
import { ICONO_DEL_MENU, gruposQueArrancanPlegados, gruposVisibles, itemActivo, partesConItemPropio } from '../lib/menu'
import { bordesConMas, muestraLosItems } from '../lib/menu-lateral'
import { Toaster } from './Toaster'
import { MiClaveModal } from './MiClaveModal'
import { AvisoLocalPorAsignar, ElegirLocalAlEntrar, SelectorSucursal } from './SelectorSucursal'
import { Campana } from './Campana'
import { DescargarPOS } from './DescargarPOS'
import { AvisoDeCuenta } from './AvisoDeCuenta'
import { useEsPlataforma } from '../lib/es-plataforma'
import { useMiPlan } from '../lib/mi-plan'
import { useIdentificarPersona } from '../lib/analitica'
import { AyudaDelMenu } from './AyudaDelMenu'
import { Icono, type NombreIcono } from './Icono'
import { anclaDelMenu } from '../lib/recorrido'
import { usePorRecibir } from '../lib/usePorRecibir'
import { ProveedorDelRecorrido } from './recorrido/ProveedorDelRecorrido'
import { EntradaDelRecorrido } from './recorrido/EntradaDelRecorrido'
import {
  aplicarTamanoDeLetra,
  NOMBRE_TAMANO,
  siguienteTamano,
  tamanoDeLetraGuardado,
  type TamanoDeLetra,
} from '../lib/letra'
import { guardarTema, pintarTema, temaGuardado, type Tema } from '../lib/tema'

function Item({
  to,
  label,
  icono,
  colapsado,
  activo,
  ancla,
  pendientes = 0,
}: {
  to: string
  label: string
  icono: NombreIcono
  colapsado: boolean
  activo: boolean
  /** Lo que el recorrido ilumina (ver `lib/recorrido`). */
  ancla?: string
  /** Lo que espera ahí (los traspasos por recibir, al lado de Stock). 0 no se muestra. */
  pendientes?: number
}) {
  return (
    // UN `Link`, NO UN `NavLink`. `NavLink` decide solo cuál está activo mirando
    // nada más que la ruta, y Stock, Vencimientos y Mermas son los tres
    // `/inventario`: encendía a los tres y, peor, les ponía a los tres
    // `aria-current="page"`, así que el lector de pantalla anunciaba tres
    // "página actual" seguidas. Quién está activo ya lo sabe `itemActivo`, que
    // sí mira la parte después del `?`; acá se usa esa misma respuesta para el
    // resaltado y para lo que se anuncia, que tienen que decir lo mismo.
    <Link
      to={to}
      data-recorrido={ancla}
      data-ph-capture-attribute-elemento={ancla}
      aria-current={activo ? 'page' : undefined}
      title={colapsado ? label : undefined}
      className={`flex min-h-11 scroll-mb-6 scroll-mt-6 items-center gap-2.5 rounded-lg py-2 text-sm transition-colors duration-150 ${
        colapsado ? 'justify-center px-2' : 'px-3'
      } ${
        activo
          ? // El activo es una PASTILLA NEUTRA, no un bloque del color de la
            // marca: el acento es whitelabel y con un tenant de acento fuerte
            // el menú entero se volvía un semáforo. El color va en los íconos,
            // en todos (ver `ICONO_DEL_MENU`).
            'bg-bgsoft font-semibold text-tinta'
          : 'text-gris hover:bg-bgsoft hover:text-tinta'
      }`}
    >
      <Icono nombre={icono} className={ICONO_DEL_MENU} />
      {!colapsado && <span className="truncate">{label}</span>}
      {pendientes > 0 && (
        <span
          aria-label={`${pendientes} por recibir`}
          title={`${pendientes} por recibir`}
          className={`${colapsado ? '' : 'ml-auto'} rounded-full bg-alerta px-1.5 text-xs font-semibold leading-5 text-white`}
        >
          {pendientes}
        </span>
      )}
    </Link>
  )
}

/** Los dos del pie que no son links: mismo alto y mismo gesto que un ítem. */
/**
 * El menú de la persona, en el encabezado: nombre y rol, un acceso directo a
 * Configuración (para quien puede entrar), tamaño de letra, modo oscuro,
 * cambiar la clave y cerrar sesión. Se cierra al tocar afuera o con Esc.
 */
function MenuDeUsuario({
  nombre,
  conConfiguracion,
  letra,
  onLetra,
  tema,
  onTema,
  onClave,
  onSalir,
}: {
  nombre: string
  /** Si la persona puede entrar a Configuración: el mismo permiso que el ítem del menú lateral. */
  conConfiguracion: boolean
  letra: TamanoDeLetra
  onLetra: () => void
  tema: Tema
  onTema: () => void
  onClave: () => void
  onSalir: () => void
}) {
  const [abierto, setAbierto] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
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
  const siguiente = letra === 'normal' ? 'Letra grande' : letra === 'grande' ? 'Letra muy grande' : NOMBRE_TAMANO.normal
  const opcion =
    'flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm text-tinta transition-colors hover:bg-bgsoft'
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        data-recorrido="menu-letra"
        data-ph-capture-attribute-elemento="menu-letra"
        onClick={() => setAbierto((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={abierto}
        aria-label={`Menú de ${nombre}: ${conConfiguracion ? 'configuración, ' : ''}letra, modo oscuro, clave y cerrar sesión`}
        className="flex min-h-11 min-w-11 max-w-[14rem] items-center justify-center gap-2 rounded-lg border border-linea px-2 text-sm text-tinta transition-colors hover:bg-bgsoft sm:px-3"
      >
        <Icono nombre="usuarios" />
        {/* En el teléfono no cabe el nombre al lado de la campana y el local:
            queda el ícono, y el nombre adentro del menú. */}
        <span className="hidden truncate sm:inline">{nombre}</span>
        <span aria-hidden className="hidden text-grisclaro sm:inline">
          ▾
        </span>
      </button>
      {abierto && (
        <div
          role="menu"
          className="anim-flotante absolute right-0 z-50 mt-2 w-60 overflow-hidden rounded-xl border border-linea bg-white p-1.5 shadow-[0_12px_32px_rgba(26,34,49,.10)]"
        >
          <div className="px-3 pb-1 pt-2 text-xs font-medium text-gris sm:hidden">{nombre}</div>
          {/* Configuración a mano desde cualquier pantalla (pedido del 04-11-2026). */}
          {conConfiguracion && (
            <>
              <Link role="menuitem" to="/configuracion" className={opcion} onClick={() => setAbierto(false)}>
                <Icono nombre="config" />
                Configuración
              </Link>
              <div className="my-1 border-t border-linea" />
            </>
          )}
          <button role="menuitem" type="button" className={opcion} onClick={() => { onLetra(); }}>
            <Icono nombre="letra" />
            <span>
              {siguiente}
              <span className="block text-xs text-gris">Ahora: {NOMBRE_TAMANO[letra].toLowerCase()}</span>
            </span>
          </button>
          <button role="menuitem" type="button" className={opcion} onClick={() => { onTema(); }}>
            <Icono nombre="luna" />
            <span>
              {tema === 'oscuro' ? 'Volver al modo claro' : 'Modo oscuro'}
              <span className="block text-xs text-gris">
                {tema === 'oscuro' ? 'Ahora: fondo oscuro' : 'Fondo oscuro, cansa menos de noche'}
              </span>
            </span>
          </button>
          <button role="menuitem" type="button" className={opcion} onClick={() => { setAbierto(false); onClave(); }}>
            <Icono nombre="clave" />
            Cambiar mi clave
          </button>
          <div className="my-1 border-t border-linea" />
          <button
            role="menuitem"
            type="button"
            className={`${opcion} text-error hover:bg-errorbg`}
            onClick={() => { setAbierto(false); onSalir(); }}
          >
            <Icono nombre="salir" />
            Cerrar sesión
          </button>
        </div>
      )}
    </div>
  )
}


const LLAVE_COLAPSADO = 'gestio.menu.colapsado'

export function AppLayout() {
  const { user, logout, config } = useAuth()
  // La medición de uso reconoce a la persona solo por su id, y sabe de qué
  // negocio y plan es para poder mirar por cada uno (ver `lib/analitica`).
  const { plan } = useMiPlan()
  useIdentificarPersona(user, {
    plan: plan?.plan,
    estadoDelPlan: plan?.estado,
    rubro: config?.rubro,
    emiteConSii: config ? (config.modulosActivos ?? []).includes('fiscal') : undefined,
  })
  const navigate = useNavigate()
  /** Hasta lg el menú tapa el contenido: en tablet 224px fijos se comen media pantalla. */
  const [menuAbierto, setMenuAbierto] = useState(false)
  /**
   * El menú angosto, de solo iconos. Se recuerda entre visitas SOLO en
   * pantallas chicas (menos de 1280 px), donde de verdad hace falta el lugar:
   * ahí el que trabaja todo el día lo deja angosto y no quiere volver a
   * angostarlo cada mañana. En una pantalla ancha no se guarda: si alguien lo
   * tocó sin querer, mañana el menú vuelve con sus nombres. Quedarse en un menú
   * de puros dibujitos sin saber cómo se volvió fue de lo peor del recorrido con
   * personas mayores.
   */
  const [colapsado, setColapsado] = useState(
    () => window.innerWidth < 1280 && localStorage.getItem(LLAVE_COLAPSADO) === '1',
  )
  const [miClave, setMiClave] = useState(false)
  /**
   * GRUPOS PLEGADOS, Y ARRANCAN PLEGADOS.
   *
   * Con todos los módulos encendidos el menú tiene 22 ítems y no entran: en un
   * notebook de 800 px se veían 11, y la mitad quedaba abajo del corte sin que
   * nada avisara que seguía. Escondido abajo del menú es tan escondido como
   * escondido adentro de otra pantalla.
   *
   * Plegados de entrada, lo que se ve es el MAPA: los cuatro de arriba, que son
   * los de todos los días, y el título de cada grupo. Nada queda fuera de la
   * pantalla, y abrir un grupo es un toque. El grupo donde estás parado se abre
   * solo, así que la pantalla actual siempre se ve en su lugar.
   *
   * Lo que la persona pliega o despliega a mano se guarda y manda por encima de
   * esto: si abrió Catálogo y lo quiere abierto, queda abierto.
   */
  const [plegados, setPlegados] = useState<Set<string>>(() => {
    try {
      const guardado = localStorage.getItem('gestio.menu.plegados')
      if (guardado !== null) return new Set(JSON.parse(guardado) as string[])
    } catch {
      /* sin almacenamiento, se arranca plegado igual */
    }
    return new Set(gruposQueArrancanPlegados(TERMINOS_POR_DEFECTO))
  })
  /**
   * El grupo que el recorrido abre para mostrar qué hay adentro. Manda sobre
   * lo plegado solo mientras dura ese paso, y NO se guarda: lo que la persona
   * dejó plegado sigue plegado cuando el recorrido termina.
   */
  const [cajonDelRecorrido, setCajonDelRecorrido] = useState<string | null>(null)
  function alternarGrupo(titulo: string) {
    setPlegados((prev) => {
      const next = new Set(prev)
      if (next.has(titulo)) next.delete(titulo)
      else next.add(titulo)
      try {
        localStorage.setItem('gestio.menu.plegados', JSON.stringify([...next]))
      } catch {
        /* sin almacenamiento, vale para esta sesión */
      }
      return next
    })
  }
  /** El tamaño de letra elegido en este equipo. Se aplica al montar y al cambiar. */
  const [letra, setLetra] = useState<TamanoDeLetra>(() => tamanoDeLetraGuardado())
  useEffect(() => {
    aplicarTamanoDeLetra(letra)
  }, [letra])
  /**
   * El modo oscuro, apagado salvo que esta persona lo haya prendido en esta
   * sesión: cada sesión nueva empieza en claro. Antes de pintar (`useLayoutEffect`) para que no se vea un cuadro del
   * tema anterior, y al irse vuelve a claro: el ingreso y las páginas públicas
   * no son del sistema (ver `lib/tema`).
   */
  const [tema, setTema] = useState<Tema>(() => temaGuardado())
  useLayoutEffect(() => {
    guardarTema(tema)
    pintarTema(tema)
    return () => pintarTema('claro')
  }, [tema])
  const { pathname, search } = useLocation()

  useEffect(() => setMenuAbierto(false), [pathname])

  useEffect(() => {
    if (window.innerWidth < 1280) localStorage.setItem(LLAVE_COLAPSADO, colapsado ? '1' : '0')
  }, [colapsado])

  useEffect(() => {
    if (!menuAbierto) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuAbierto(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuAbierto])

  const terminos = useTerminos()
  /**
   * El admin ve todo; al resto le muestra solo los módulos que le otorgaron.
   * La regla vive en `lib/permisos.ts`, compartida con el router para que menú
   * y URL no se contradigan.
   *
   * Además de los permisos de la persona, manda lo que el NEGOCIO tiene
   * encendido: lo que apagó en Configuración no le aparece a nadie. Un grupo
   * que queda sin ítems no se dibuja, porque un rótulo solo parece un error.
   */
  const delNegocio = config?.modulosActivos
  const grupos = gruposVisibles(terminos, user, delNegocio)
  const porRecibir = usePorRecibir()
  const esPlataforma = useEsPlataforma()

  /** Angosto solo en escritorio: en el cajón del celular el menú va entero. */
  const angosto = colapsado && !menuAbierto

  /**
   * Las partes que tienen ítem propio, por pantalla. La regla vive en
   * `lib/menu` junto con `itemActivo`, que es quien la usa.
   */
  const partesPorRuta = partesConItemPropio(grupos)
  const partesDe = (ruta: string) => partesPorRuta.get(ruta) ?? []

  /**
   * QUÉ BORDE DEL MENÚ TIENE MÁS CONTENIDO ESCONDIDO. El menú no muestra barra
   * de scroll (ver `.menu-lateral` en index.css): lo que avisa que sigue es un
   * desvanecido en ese borde. Se recalcula al scrollear, al cambiar el alto de
   * la ventana y cuando se abre o se pliega un grupo.
   */
  const navRef = useRef<HTMLElement>(null)
  const [bordes, setBordes] = useState({ arriba: false, abajo: false })
  const medirBordes = useCallback(() => {
    const nav = navRef.current
    if (!nav) return
    const nuevos = bordesConMas(nav)
    setBordes((b) => (b.arriba === nuevos.arriba && b.abajo === nuevos.abajo ? b : nuevos))
  }, [])
  const cuantosGrupos = grupos.length
  useEffect(() => {
    const nav = navRef.current
    if (!nav || typeof ResizeObserver === 'undefined') return
    // Se observa el menú y cada grupo: abrir o plegar uno cambia el alto de su
    // grupo sin cambiar el del menú, que es fijo.
    const observador = new ResizeObserver(() => medirBordes())
    observador.observe(nav)
    for (const hijo of Array.from(nav.children)) observador.observe(hijo)
    medirBordes()
    return () => observador.disconnect()
  }, [medirBordes, cuantosGrupos, angosto, menuAbierto])
  /**
   * LA PANTALLA ACTUAL, A LA VISTA. Con un rubro completo el menú puede no
   * caber, y el ítem de la pantalla donde estás quedaba abajo del borde, sin
   * barra que avisara. Se trae a la vista cada vez que cambia la pantalla.
   */
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' })
  }, [pathname, search])

  const pantalla = (
    <div className="flex h-full bg-bgsoft">
      {miClave && <MiClaveModal onClose={() => setMiClave(false)} />}
      <Toaster />
      {menuAbierto && (
        <button
          aria-label="Cerrar el menú"
          onClick={() => setMenuAbierto(false)}
          className="fixed inset-0 z-30 bg-tinta/20 backdrop-blur-[2px] lg:hidden"
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex shrink-0 flex-col border-r border-linea bg-white transition-[transform,width] duration-200 ease-out lg:static lg:translate-x-0 ${
          angosto ? 'w-[68px]' : 'w-56'
        } ${menuAbierto ? 'translate-x-0' : 'invisible -translate-x-full lg:visible'}`}
      >
        <div
          className={`flex items-center py-4 ${
            angosto ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!angosto && (
            <div className="text-lg font-semibold tracking-[-0.02em]">
              hi<span className="text-acento">gestio</span>
            </div>
          )}
          {/* En el teléfono el menú es un cajón que se abre encima: tocar
              afuera lo cierra, pero eso no se ve. La × sí. */}
          {menuAbierto && (
            <button
              type="button"
              onClick={() => setMenuAbierto(false)}
              aria-label="Cerrar el menú"
              className="grid h-11 w-11 place-items-center rounded-lg text-2xl leading-none text-gris transition-colors hover:bg-bgsoft hover:text-tinta lg:hidden"
            >
              ×
            </button>
          )}
          {/* Angostar y ensanchar es la MISMA tecla, en el mismo lugar: si el
              botón se moviera al colapsar, volver sería una búsqueda. */}
          <button
            onClick={() => setColapsado((c) => !c)}
            aria-label={angosto ? 'Ver el menú con nombres' : 'Angostar el menú a solo iconos'}
            title={angosto ? 'Ver el menú con nombres' : 'Angostar el menú a solo iconos'}
            className={`hidden min-h-11 min-w-11 flex-col items-center justify-center rounded-lg text-grisclaro transition-colors hover:bg-bgsoft hover:text-tinta lg:flex ${
              angosto ? 'px-1' : 'px-2'
            }`}
          >
            <Icono nombre="panel" />
            {/* Angosto, el dibujito solo no dice cómo se vuelve: la palabra sí. */}
            {angosto && <span className="mt-0.5 text-xs leading-none">Menú</span>}
          </button>
        </div>

        {/* EL MENÚ ES UNA SOLA COLUMNA QUE SCROLLEA ENTERA, SI HACE FALTA.
            Antes lo que sobraba se lo repartían los grupos abiertos y cada uno
            scrolleaba por dentro: con uno abierto, los de abajo quedaban al
            fondo de la pantalla con un hueco en el medio, y con varios cada
            grupo mostraba una fila y media con su propia barra. Plegados de
            entrada, el mapa entero sigue cabiendo sin scroll; si alguien abre
            varios y no cabe, avisa el "Ver más" del pie. */}
        <div className="relative flex min-h-0 flex-1 flex-col">
        <nav
          ref={navRef}
          onScroll={medirBordes}
          className="menu-lateral flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-2"
        >
          {grupos.map((grupo, i) => {
            // EL GRUPO DONDE ESTÁS PARADO SE ABRE SOLO. Si no, la pantalla
            // actual no aparece en el menú y no hay forma de saber dónde estás.
            const tieneLaPantallaActual = grupo.items.some((item) =>
              itemActivo({
                to: item.to,
                end: item.end,
                pathname,
                search,
                partes: partesDe(item.to.split('?')[0]),
              }),
            )
            const plegado =
              grupo.titulo !== undefined &&
              plegados.has(grupo.titulo) &&
              !tieneLaPantallaActual &&
              grupo.titulo !== cajonDelRecorrido
            return (
              // CADA GRUPO OCUPA LO QUE NECESITA. Antes el abierto pedía `flex-1`:
              // con uno abierto, los de abajo se iban al fondo de la columna, y
              // con varios se repartían el alto en partes iguales y cada uno
              // scrolleaba por dentro, con filas cortadas por la mitad. Ahora, si
              // no cabe, scrollea el menú entero.
              <div
                key={grupo.titulo ?? i}
                // Los grupos con título son "los cajones" que el recorrido muestra juntos.
                data-recorrido={grupo.titulo ? 'menu-cajones' : undefined}
                data-ph-capture-attribute-elemento={grupo.titulo ? 'menu-cajones' : undefined}
                className={`flex shrink-0 flex-col ${i === 0 ? 'mb-1 pb-1' : 'mb-1'}`}
              >
                {grupo.titulo &&
                  (angosto ? (
                    <div className="mx-2 my-2 border-t border-linea" />
                  ) : (
                    // El título del grupo se toca y pliega el grupo: con todos los
                    // módulos de un rubro prendidos el menú no cabe en un notebook,
                    // y esconder "Papeles" un rato es la forma de tener a mano lo
                    // del día. Queda guardado en este equipo.
                    <button
                      type="button"
                      onClick={() => alternarGrupo(grupo.titulo!)}
                      aria-expanded={!plegado}
                      className="flex min-h-11 w-full items-center justify-between px-3 pb-0.5 pt-2 text-left text-xs font-semibold uppercase tracking-[0.08em] text-grisclaro hover:text-tinta"
                    >
                      <span>{grupo.titulo}</span>
                      {/* Una flecha dibujada, que gira al plegar: los triángulos de texto
                          salían de un tamaño distinto en cada sistema. */}
                      <svg
                        viewBox="0 0 16 16"
                        aria-hidden
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={1.75}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${plegado ? '-rotate-90' : ''}`}
                      >
                        <path d="M4 6l4 4 4-4" />
                      </svg>
                    </button>
                  ))}
                {muestraLosItems({ plegado, angosto }) && (
                  <div className="space-y-0.5">
                    {grupo.items.map((n) => (
                      <Item
                        key={n.to}
                        to={n.to}
                        label={n.label}
                        icono={n.icono}
                        colapsado={angosto}
                        ancla={anclaDelMenu(n.to)}
                        pendientes={n.to === '/inventario' ? porRecibir : 0}
                        activo={itemActivo({
                          to: n.to,
                          end: n.end,
                          pathname,
                          search,
                          partes: partesDe(n.to.split('?')[0]),
                        })}
                      />
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </nav>
        {/* SIN BARRA DE SCROLL, PERO AVISANDO QUE HAY MÁS. Arriba basta un
            desvanecido: lo de arriba ya se vio. Abajo, el mismo "ver más" que la
            cuenta de Vender, porque lo que no se ve abajo es justo lo que nadie
            sabe que existe. */}
        {bordes.arriba && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 h-6 bg-gradient-to-b from-white to-transparent"
          />
        )}
        {bordes.abajo && (
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-white to-transparent" />
        )}
        </div>
        {/* EL "VER MÁS" VA DEBAJO DEL MENÚ, NO ENCIMA. Flotando sobre la lista
            tapaba justo lo que avisaba: en un notebook de 800 px de alto se
            paraba encima de Fiado, de Reportes y del título Catálogo (auditoría
            del 16-10). En su propia fila le quita su alto al menú en vez de
            esconder dos entradas, y desaparece al llegar al final. */}
        {bordes.abajo && (
          <div className="flex justify-center px-3 pb-1">
            <button
              type="button"
              onClick={() => {
                const nav = navRef.current
                nav?.scrollBy({ top: nav.clientHeight * 0.6, behavior: 'smooth' })
              }}
              aria-label="Ver lo que sigue del menú"
              title="Ver lo que sigue del menú"
              className="inline-flex min-h-11 items-center gap-1 rounded-full border border-linea bg-white px-3 text-xs font-medium text-gris shadow-sm transition-colors hover:bg-bgsoft hover:text-tinta"
            >
              {!angosto && 'Ver más'}
              <svg
                viewBox="0 0 16 16"
                aria-hidden
                fill="none"
                stroke="currentColor"
                strokeWidth={1.75}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-3.5 w-3.5 shrink-0"
              >
                <path d="M4 6l4 4 4-4" />
              </svg>
            </button>
          </div>
        )}

        <div className="m-3 space-y-0.5 border-t border-linea pt-2">
          {/* El tutorial, arriba de la Ayuda: donde mira el que se perdió. */}
          <EntradaDelRecorrido colapsado={angosto} />
          {/* Fuera del menú que scrollea y sin permiso que la esconda: la
              ayuda se ve siempre, en cualquier pantalla y para cualquiera. */}
          <AyudaDelMenu colapsado={angosto} />
          {user?.esAdmin && puedeVer(user, 'config', delNegocio) && (
            <Item
              to="/usuarios"
              label="Usuarios"
              icono="usuarios"
              colapsado={angosto}
              activo={pathname === '/usuarios'}
            />
          )}
          {/* LA CONSOLA DE LA PLATAFORMA, solo si el backend dice que esta
              persona es de la plataforma. No depende de ningún módulo del
              negocio: es nuestra, no del comerciante. */}
          {esPlataforma === true && (
            <Item
              to="/plataforma"
              label="Plataforma"
              icono="ojo"
              colapsado={angosto}
              activo={pathname === '/plataforma'}
            />
          )}
          {/* Configuración, la última del pie (pedido del 04-11-2026): es lo que
              menos se toca en el día. También se llega desde el menú de la persona, arriba. */}
          {puedeVer(user, 'config', delNegocio) && (
            <Item
              to="/configuracion"
              label="Configuración"
              icono="config"
              colapsado={angosto}
              activo={pathname === '/configuracion'}
            />
          )}
        </div>
      </aside>

      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Arriba de todo: si la prueba vence o el negocio no puede vender, se
            ve antes que cualquier otra cosa, en todas las pantallas. */}
        <AvisoDeCuenta />
        <header className="flex items-center justify-between gap-2 border-b border-linea bg-white px-4 py-2 lg:px-8 lg:py-3">
          <div className="flex min-w-0 items-center gap-3">
            <button
              data-recorrido="menu-abrir"
              data-ph-capture-attribute-elemento="menu-abrir"
              onClick={() => setMenuAbierto(true)}
              aria-label="Abrir el menú"
              aria-expanded={menuAbierto}
              className="min-h-11 shrink-0 rounded-lg border border-linea px-3 text-sm text-gris transition-colors hover:bg-bgsoft hover:text-tinta lg:hidden"
            >
              Menú
            </button>
            {/* El nombre del negocio se corta con puntos suspensivos antes que
                partirse en tres líneas y empujar todo lo demás en un teléfono. */}
            <div className="min-w-0 truncate text-sm font-semibold capitalize tracking-[-0.01em]">
              {tokens.tenant ?? 'HiGestio'}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 lg:gap-3">
            {/* El programa de la caja, a mano donde se vende (ver `DescargarPOS`). */}
            {pathname === '/pos' && <DescargarPOS />}
            <SelectorSucursal />
            <Campana />
            {/* EL MENÚ DE LA PERSONA: su nombre, la letra, la clave y salir. Antes
                estas tres cosas ocupaban el pie del menú lateral y no dejaban
                lugar para las pantallas; y "Administrador" arriba a la derecha
                parecía un botón que no hacía nada. Dice el perfil y no
                "Usuario", que no dice nada: el catálogo que se compara es lo
                que el negocio tiene encendido, que es lo que se le pudo dar. */}
            <MenuDeUsuario
              nombre={
                (user &&
                  perfilDelUsuario(
                    { esAdmin: user.esAdmin, modulosPermitidos: user.modulos },
                    config?.modulosActivos ?? null,
                    config?.modulosActivos,
                  )) ||
                'Mi cuenta'
              }
              conConfiguracion={puedeVer(user, 'config', delNegocio)}
              letra={letra}
              onLetra={() => setLetra((t) => siguienteTamano(t))}
              tema={tema}
              onTema={() => setTema((t) => (t === 'oscuro' ? 'claro' : 'oscuro'))}
              onClave={() => setMiClave(true)}
              onSalir={() => {
                // A ENTRAR, no a la vitrina. Sin sesión, la raíz del dominio pelado es
                // la página de venta, y quien cierra la sesión al final del día se
                // encontraba con publicidad y un "Entrar" chico arriba a la derecha.
                logout()
                navigate('/login', { replace: true })
              }}
            />
          </div>
        </header>
        <main className="flex-1 overflow-auto p-4 lg:p-8">
          {/* Ancho de lectura tope: en un monitor de 27 pulgadas una tabla de
              borde a borde obliga a barrer la cabeza para seguir una fila. */}
          {/* Alto completo en pantallas grandes: el mostrador (Vender) reparte
              el alto entre productos y cuenta, cada uno con su scroll. Las demás
              pantallas crecen hacia abajo igual que siempre. */}
          <div className="mx-auto w-full max-w-[1400px] lg:h-full">
            <AvisoLocalPorAsignar />
            <ElegirLocalAlEntrar />
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )

  // EL RECORRIDO, UNA SOLA VEZ Y ADENTRO DEL LAYOUT: navega entre pantallas y
  // señala el menú, así que se le pasa cómo abrir el cajón del teléfono y cómo
  // mostrar un grupo del menú (ver `components/recorrido`).
  return (
    <ProveedorDelRecorrido alPedirMenu={setMenuAbierto} alPedirCajon={setCajonDelRecorrido}>
      {pantalla}
    </ProveedorDelRecorrido>
  )
}
