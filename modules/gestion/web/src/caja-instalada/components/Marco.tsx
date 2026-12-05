import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { cajaApi, cajaPreferida } from '../../api/caja'
import { tokens } from '../../api/client'
import { usuariosApi } from '../../api/usuarios'
import { Toaster } from '../../components/Toaster'
import { Modal } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { MENSAJE_ELEGIR_LOCAL } from '../../lib/local-para-operar'
import { puedeVerLaRuta } from '../../lib/permisos'
import { useEsConsolidado } from '../../lib/sucursal'
import { guardarTemaDeLaCaja, pintarTema, temaDeLaCajaGuardado, type Tema } from '../../lib/tema'
import { imprimirLaPagina, programaDeLaCaja, type Impresora } from '../../lib/programa-de-la-caja'
import { useFetch } from '../../lib/useFetch'
import { registrarElArmazon } from '../armazon/registrar'
import { iniciarLaSubida, useColaDeVentas } from '../lib/cola-de-la-caja'
import { iniciarLosFolios, revisarLosFolios } from '../lib/folios-de-la-caja'
import type { ContextoDeLaCaja } from '../lib/contexto'
import { useEnLinea } from '../lib/en-linea'
import { loUltimo } from '../lib/lo-ultimo'
import { usePantallaCompleta } from '../lib/pantalla-completa'
import { BotonDePantallaCompleta } from './BotonDePantallaCompleta'
import { textoDeLaConexion } from '../lib/sin-internet'
import { hayUnCuadroAbierto, LISTA_DE_TECLAS, PESTANA_DE_LA_TECLA, TECLAS } from '../lib/teclas'
import { Icono, Logo } from './iconos'

const PESTANAS = [
  { a: '/caja-instalada', texto: 'Vender', fin: true, tecla: TECLAS.vender },
  { a: '/caja-instalada/historial', texto: 'Historial', fin: false, tecla: TECLAS.historial },
  { a: '/caja-instalada/stock', texto: 'Stock', fin: false, tecla: TECLAS.stock },
  { a: '/caja-instalada/caja', texto: 'Caja', fin: false, tecla: TECLAS.caja },
] as const

/**
 * EL MARCO DE LA CAJA INSTALADA: arriba el negocio, la conexión y quién
 * atiende; al medio la pantalla; abajo las pestañas y las teclas. Sin el menú lateral
 * del sistema a propósito: la caja es solo para vender, y cada cosa que no es
 * vender es una puerta por donde el cajero se pierde con el cliente adelante.
 */
export function Marco() {
  const { user, config, logout } = useAuth()
  // Con red, se le pregunta al servidor cada tanto: hay red no es lo mismo que hay internet (#19).
  const enLinea = useEnLinea(() => cajaApi.hayTurnoAbierto())
  const consolidado = useEsConsolidado()
  const navegar = useNavigate()
  const { pathname } = useLocation()

  const cola = useColaDeVentas()

  // EL ARMAZÓN Y LA COLA (30-10-2026): la caja se recarga sin internet, y lo
  // vendido sin internet se sube solo mientras la caja esté en pantalla.
  useEffect(() => {
    registrarElArmazon()
    return iniciarLaSubida()
  }, [])

  // LOS FOLIOS PROPIOS (30-10-2026): con internet, la caja se aparta números
  // de boleta para imprimir la boleta de verdad si se corta (`lib/folios-propios`).
  // Solo si el negocio emite; la sesión puede llegar después, por eso el ref.
  const emiteConSii = (config?.modulosActivos ?? []).includes('fiscal')
  const emiteRef = useRef(emiteConSii)
  emiteRef.current = emiteConSii
  useEffect(() => iniciarLosFolios(() => emiteRef.current), [])
  useEffect(() => {
    if (emiteConSii) void revisarLosFolios()
  }, [emiteConSii])

  // Con lo último que se supo: sin internet, la cabecera sigue diciendo qué caja es y quién atiende.
  const cuentasQ = useFetch(() => loUltimo('cuentas', () => cajaApi.cuentas()).catch(() => []))
  const nombreDeLaCaja = useMemo(() => cajaPreferida(cuentasQ.data ?? [])?.nombre ?? 'Caja', [cuentasQ.data])
  // El nombre de la persona no viene en la sesión: lo da la lista de usuarios,
  // que solo el administrador puede leer. Al cajero se le muestra la caja sola.
  const usuariosQ = useFetch(() => loUltimo('usuarios', () => usuariosApi.listar()).catch(() => []))
  const persona = useMemo(() => {
    const yo = (usuariosQ.data ?? []).find((u) => u.id === user?.usuarioId)
    return yo ? yo.nombre || yo.username : null
  }, [usuariosQ.data, user?.usuarioId])

  const negocio = config?.nombreFantasia || tokens.tenant || 'Mi negocio'
  const puedeVender = puedeVerLaRuta(user, '/pos', config?.modulosActivos)
  // STOCK (31-10-2026): solo para quien tiene Stock en el sistema; al resto ni se le muestra.
  const puedeStock = puedeVerLaRuta(user, '/inventario', config?.modulosActivos)
  const pestanas = PESTANAS.filter((p) => p.texto !== 'Stock' || puedeStock)
  const [viendoTeclas, setViendoTeclas] = useState(false)
  const [viendoImpresora, setViendoImpresora] = useState(false)
  const pantalla = usePantallaCompleta()

  // EL MODO NOCTURNO (13-11-2026): se queda guardado en este computador (ver
  // `lib/tema`). Antes de pintar, para que no se vea un cuadro claro, y al
  // salir de la caja vuelve a claro: el ingreso no es de la caja.
  const [tema, setTema] = useState<Tema>(() => temaDeLaCajaGuardado())
  useLayoutEffect(() => {
    guardarTemaDeLaCaja(tema)
    pintarTema(tema)
    return () => pintarTema('claro')
  }, [tema])

  // LAS TECLAS DE LAS PESTAÑAS, desde cualquier pantalla. Con un cuadro abierto
  // (cobrando, la clave del admin) no se mueve nada: se cierra primero.
  const pestanasRef = useRef(pestanas)
  pestanasRef.current = pestanas
  useEffect(() => {
    const alApretar = (e: KeyboardEvent) => {
      const a = PESTANA_DE_LA_TECLA[e.key]
      if (a === undefined) return
      e.preventDefault()
      if (hayUnCuadroAbierto() || !pestanasRef.current.some((p) => p.a === a)) return
      navegar(a)
    }
    window.addEventListener('keydown', alApretar)
    return () => window.removeEventListener('keydown', alApretar)
  }, [navegar])

  return (
    <div className="flex h-dvh flex-col bg-white text-tinta">
      <header className="flex h-[60px] shrink-0 items-center justify-between border-b border-linea bg-white px-7">
        {/* Por la línea base: "gestio" y el negocio quedan sobre la misma línea (el ícono y la raya, al centro). */}
        <div className="flex min-w-0 items-baseline gap-3.5">
          <Logo />
          <span className="h-[22px] w-px self-center bg-linea" />
          <span className="truncate text-[15px] font-semibold">{negocio}</span>
        </div>
        <div className="flex items-center gap-6">
          <Conexion enLinea={enLinea} porSubir={cola.porSubir} conProblema={cola.conProblema} sinGuardar={cola.sinGuardar} />
          <MenuDeLaPersona
            texto={persona ? `${persona} · ${nombreDeLaCaja}` : nombreDeLaCaja}
            onImpresora={programaDeLaCaja() ? () => setViendoImpresora(true) : undefined}
            tema={tema}
            onTema={() => setTema((t) => (t === 'oscuro' ? 'claro' : 'oscuro'))}
            pantalla={pantalla.disponible ? pantalla : undefined}
            onSalir={() => {
              logout()
              navegar('/login', { replace: true })
            }}
          />
        </div>
      </header>

      {!puedeVender ? (
        <Aviso titulo="No tienes acceso a vender">
          Pídele al administrador que te habilite Ventas para usar la caja.
        </Aviso>
      ) : consolidado ? (
        <Aviso titulo="Elige en qué local estás">{MENSAJE_ELEGIR_LOCAL}</Aviso>
      ) : (
        <Outlet context={{ nombreDeLaCaja, persona, enLinea } satisfies ContextoDeLaCaja} />
      )}

      <nav className="relative flex h-[72px] shrink-0 items-center justify-center gap-2 border-t border-linea bg-white">
        {pestanas.map((p) => (
          <NavLink
            key={p.a}
            to={p.a}
            end={p.fin}
            className={({ isActive }) =>
              `inline-flex h-11 w-[132px] items-center justify-center gap-2 rounded-[10px] border text-[15px] font-semibold transition-colors ${
                // Cerrar la caja es parte de Caja: la pestaña sigue marcada.
                isActive || (p.texto === 'Caja' && pathname.startsWith('/caja-instalada/cerrar'))
                  ? 'border-tinta bg-tinta text-white'
                  : 'border-linea bg-white text-gris hover:bg-bgsoft'
              }`
            }
          >
            {p.texto}
            <span className="font-mono text-xs font-medium opacity-60">{p.tecla}</span>
          </NavLink>
        ))}
        <button
          type="button"
          onClick={() => setViendoTeclas(true)}
          className="absolute right-7 inline-flex h-11 items-center rounded-[10px] px-3 text-sm font-semibold text-gris hover:bg-bgsoft"
        >
          Teclas
        </button>
      </nav>
      {viendoTeclas && <ListaDeTeclas onClose={() => setViendoTeclas(false)} />}
      {viendoImpresora && <ElegirImpresora onClose={() => setViendoImpresora(false)} />}
      <Toaster />
    </div>
  )
}

/**
 * LA CONEXIÓN Y LO QUE ESPERA SUBIR: "Sin internet · 2 ventas por subir" en
 * ámbar, "2 por subir" mientras suben con internet, las que no pudieron subir
 * en rojo, y "En línea" cuando no queda nada (ver `textoDeLaConexion`).
 */
function Conexion({
  enLinea,
  porSubir,
  conProblema,
  sinGuardar,
}: {
  enLinea: boolean
  porSubir: number
  conProblema: number
  sinGuardar: number
}) {
  const { texto, tono } = textoDeLaConexion({ enLinea, porSubir, conProblema, sinGuardar })
  if (tono === 'ok') {
    return (
      <span className="inline-flex items-center gap-2 text-sm font-medium text-gris">
        <span className="h-2 w-2 rounded-full bg-ok" />
        {texto}
      </span>
    )
  }
  return (
    <Link
      to="/caja-instalada/historial"
      className={`inline-flex h-8 items-center gap-2 rounded-lg border px-3 text-sm font-semibold ${
        tono === 'error' ? 'border-errorlinea bg-errorbg text-error' : 'border-alertalinea bg-alertabg text-alerta'
      }`}
    >
      <Icono nombre={enLinea ? 'nube' : 'sinnube'} tam={16} />
      {texto}
    </Link>
  )
}

/**
 * Quién atiende, y al tocarlo: la impresora (solo en el programa), el modo
 * nocturno, la pantalla completa (donde se puede) y cerrar la sesión. El modo
 * nocturno y la pantalla completa vivían sueltos arriba; desde el 15-11-2026 van
 * aquí, para dejar la cabecera solo con el negocio, la conexión y quién atiende.
 * "Ir al sistema" se sacó el 31-10-2026: el programa es solo la caja y no
 * llevaba a ninguna parte.
 */
function MenuDeLaPersona({
  texto,
  onImpresora,
  tema,
  onTema,
  pantalla,
  onSalir,
}: {
  texto: string
  onImpresora?: () => void
  tema: Tema
  onTema: () => void
  pantalla?: { activa: boolean; delPrograma: boolean; alternar: () => void }
  onSalir: () => void
}) {
  const [abierto, setAbierto] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!abierto) return
    const fuera = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setAbierto(false)
    }
    document.addEventListener('mousedown', fuera)
    return () => document.removeEventListener('mousedown', fuera)
  }, [abierto])
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setAbierto((a) => !a)}
        aria-expanded={abierto}
        className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-tinta"
      >
        <span className="text-gris">
          <Icono nombre="persona" />
        </span>
        {texto}
      </button>
      {abierto && (
        <div className="absolute right-0 z-30 mt-1 w-[17rem] overflow-hidden rounded-lg border border-linea bg-white py-1 shadow-lg">
          {onImpresora && (
            <button
              type="button"
              onClick={() => {
                setAbierto(false)
                onImpresora()
              }}
              className={FILA_DEL_MENU}
            >
              <span className="text-gris">
                <Icono nombre="imprimir" tam={16} />
              </span>
              Impresora
            </button>
          )}
          {/* Se queda abierto al cambiar: se ve al tiro cómo queda y se vuelve con el mismo toque. */}
          <button type="button" onClick={onTema} aria-pressed={tema === 'oscuro'} className={FILA_DEL_MENU}>
            <span className="text-gris">
              <Icono nombre={tema === 'oscuro' ? 'sol' : 'luna'} tam={16} />
            </span>
            {tema === 'oscuro' ? 'Modo claro' : 'Modo nocturno'}
          </button>
          {pantalla && (
            <BotonDePantallaCompleta
              {...pantalla}
              alternar={() => {
                setAbierto(false)
                pantalla.alternar()
              }}
            />
          )}
          <div className="my-1 border-t border-linea" />
          <button type="button" onClick={onSalir} className={FILA_DEL_MENU}>
            <span className="text-gris">
              <Icono nombre="salir" tam={16} />
            </span>
            Cerrar sesión
          </button>
        </div>
      )}
    </div>
  )
}

const FILA_DEL_MENU = 'flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm hover:bg-bgsoft'

/**
 * A QUÉ IMPRESORA VA EL PAPEL, en el programa. Sin elegir, a la que el
 * computador tiene por defecto, que en una caja suele ser la térmica. Queda
 * guardado en este computador.
 */
function ElegirImpresora({ onClose }: { onClose: () => void }) {
  const [impresoras, setImpresoras] = useState<Impresora[] | null>(null)
  const [elegida, setElegida] = useState<string | null>(null)
  const [probando, setProbando] = useState(false)
  useEffect(() => {
    const programa = programaDeLaCaja()
    if (!programa) return
    void Promise.all([programa.impresoras(), programa.impresoraElegida()]).then(([lista, nombre]) => {
      setImpresoras(lista)
      setElegida(nombre && lista.some((i) => i.nombre === nombre) ? nombre : null)
    })
  }, [])

  function elegir(nombre: string | null) {
    setElegida(nombre)
    void programaDeLaCaja()?.elegirImpresora(nombre)
  }

  // Sin una por defecto, el programa usa la primera que encuentra (escritorio/principal.js).
  const porDefecto = impresoras?.find((i) => i.porDefecto) ?? impresoras?.[0]
  const opcion = (activa: boolean) =>
    `flex w-full items-center justify-between rounded-[10px] border px-4 py-3 text-left text-[15px] ${
      activa ? 'border-tinta bg-bgsoft font-semibold' : 'border-linea hover:bg-bgsoft'
    }`

  return (
    <Modal open onClose={onClose} title="Impresora" sinPreguntarAlCerrar>
      <p className="mb-4 text-sm text-gris">Las boletas y los comprobantes salen directo a esta impresora, sin preguntar.</p>
      {impresoras === null ? (
        <p className="text-sm text-gris">Buscando impresoras</p>
      ) : impresoras.length === 0 ? (
        <p className="text-sm text-alerta">Este computador no tiene impresoras. Conecta la impresora y vuelve a abrir esta ventana.</p>
      ) : (
        <div className="space-y-2">
          <button type="button" onClick={() => elegir(null)} className={opcion(elegida === null)}>
            <span>La del computador</span>
            <span className="text-sm font-normal text-gris">{porDefecto?.texto}</span>
          </button>
          {impresoras.map((i) => (
            <button key={i.nombre} type="button" onClick={() => elegir(i.nombre)} className={opcion(elegida === i.nombre)}>
              <span>{i.texto}</span>
            </button>
          ))}
        </div>
      )}
      {impresoras && impresoras.length > 0 && (
        <button
          type="button"
          disabled={probando}
          onClick={() => {
            setProbando(true)
            void imprimirPrueba().finally(() => setProbando(false))
          }}
          className="mt-5 inline-flex h-11 items-center rounded-[10px] border border-linea px-4 text-sm font-semibold hover:bg-bgsoft disabled:opacity-50"
        >
          {probando ? 'Imprimiendo' : 'Imprimir una prueba'}
        </button>
      )}
    </Modal>
  )
}

/**
 * Un papel corto para ver que la impresora elegida responde. Usa el mismo
 * `#ticket` que la boleta, así sale con el mismo ancho; el de la última venta,
 * si está, se esconde mientras tanto para no imprimir los dos.
 */
async function imprimirPrueba() {
  const otros = [...document.querySelectorAll<HTMLElement>('#ticket')]
  for (const t of otros) t.style.setProperty('display', 'none', 'important')
  const papel = document.createElement('div')
  papel.id = 'ticket'
  papel.innerHTML = `<div style="text-align:center;font-weight:700">HiGestio Caja</div><div class="separador"></div><div>Prueba de impresión</div><div>${new Date().toLocaleString('es-CL')}</div><div class="separador"></div><div style="text-align:center">Si lees esto, la impresora está lista</div>`
  document.body.appendChild(papel)
  try {
    await new Promise((listo) => setTimeout(listo, 60))
    await imprimirLaPagina()
  } finally {
    papel.remove()
    for (const t of otros) t.style.removeProperty('display')
  }
}

/** Todas las teclas de la caja, por pantalla. */
function ListaDeTeclas({ onClose }: { onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title="Teclas rápidas" ancho="lg" sinPreguntarAlCerrar>
      <div className="grid grid-cols-2 gap-x-8 gap-y-5">
        {LISTA_DE_TECLAS.map((g) => (
          <section key={g.grupo}>
            <h3 className="mb-1.5 text-[13px] font-semibold text-grisclaro">{g.grupo}</h3>
            <ul className="space-y-1">
              {g.filas.map(([tecla, que]) => (
                <li key={tecla + que} className="flex items-baseline gap-3 text-sm">
                  <span className="w-[68px] shrink-0 font-mono text-[13px] font-semibold text-tinta">{tecla}</span>
                  <span className="text-gris">{que}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  )
}

function Aviso({ titulo, children }: { titulo: string; children: string }) {
  return (
    <main className="grid min-h-0 flex-1 place-items-center bg-bgsoft px-7">
      <div className="max-w-md text-center">
        <div className="text-lg font-semibold">{titulo}</div>
        <p className="mt-2 text-sm leading-relaxed text-gris">{children}</p>
      </div>
    </main>
  )
}
