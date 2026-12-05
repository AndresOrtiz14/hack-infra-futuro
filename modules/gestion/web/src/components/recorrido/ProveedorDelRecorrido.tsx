import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { tokens } from '../../api/client'
import { useAuth } from '../../lib/auth'
import { useMiPlan } from '../../lib/mi-plan'
import { puedeVerLaRuta } from '../../lib/permisos'
import { useTerminos } from '../../lib/terminologia'
import { toast } from '../../lib/toast'
import {
  anterior,
  avanceEnPorcentaje,
  contextoDelGuion,
  debeOfrecerse,
  empezarDesdeCero,
  esElPrimerPaso,
  esElUltimoPaso,
  etiquetaDelPaso,
  guardarRecorrido,
  hayDatosParaEntrar,
  leerRecorrido,
  minutosDelRecorrido,
  normalizar,
  partesPara,
  pasoActual,
  siguiente as elQueSigue,
  type EstadoDelRecorrido,
} from '../../lib/recorrido'
import { esPantallaAncha, usePantallaAncha } from './capa'
import { RecorridoContext, type ApiDelRecorrido } from './contexto'
import { RecorridoEnPantalla } from './RecorridoEnPantalla'
import { ReproductorDeLecciones } from './ReproductorDeLecciones'
import { ElegirComoAprender, FinDelRecorrido } from './VentanaDelRecorrido'
import { juntarLecciones, leccionesPara, leccionesVistas, leccionParaEmpezar, marcarVista } from '../../lib/lecciones'
import { usuariosApi } from '../../api/usuarios'

/** El almacenamiento del navegador, o nada: en algunos modos privados solo tocarlo ya falla. */
function almacenLocal(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/**
 * EL RECORRIDO, MONTADO UNA VEZ ADENTRO DEL LAYOUT.
 *
 * Adentro y no afuera porque navega entre pantallas y abre el menú: necesita
 * el router, y el menú es del layout. El layout le pasa cómo abrir el cajón del
 * menú en el teléfono y cómo abrir un grupo, sin que el recorrido toque lo que
 * la persona dejó plegado.
 *
 * Por dónde va cada persona queda en este equipo (`lib/recorrido`). Lo que no
 * se guarda es si está andando: un F5 a la mitad no lo vuelve a poner encima de
 * la pantalla sin que nadie lo pida; se sigue desde "Aprende a usarlo".
 */
export function ProveedorDelRecorrido({
  children,
  alPedirMenu,
  alPedirCajon,
}: {
  children: ReactNode
  /** Abre o cierra el cajón del menú del teléfono. En el computador no se llama. */
  alPedirMenu: (abierto: boolean) => void
  /** Abre ese grupo del menú mientras dura el paso (`null`: ninguno). No queda guardado. */
  alPedirCajon: (titulo: string | null) => void
}) {
  const { user, config } = useAuth()
  const terminos = useTerminos()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { plan } = useMiPlan()
  const [conTeclado] = useState(() => !(window.matchMedia?.('(pointer: coarse)').matches ?? false))
  // EL FORMATO MANDA EN EL GUION: en el celular se enseña a abrir el menú y
  // dónde queda la cuenta; en el computador, los atajos de teclado.
  const ancha = usePantallaAncha()
  const partes = partesPara(
    contextoDelGuion({ user, modulosActivos: config?.modulosActivos, terminos, conTeclado, enCelular: !ancha }),
  )

  const tenantId = user?.tenantId ?? ''
  const usuarioId = user?.usuarioId ?? ''
  const quien = `${tenantId}/${usuarioId}`
  const [estado, setEstado] = useState<EstadoDelRecorrido>(() => leerRecorrido(almacenLocal(), tenantId, usuarioId))
  const [activo, setActivo] = useState(false)
  const [final, setFinal] = useState(false)
  // La ventana de los dos caminos abierta desde el menú (la de la primera vez se decide sola, abajo).
  const [eligiendo, setEligiendo] = useState(false)
  // El reproductor de las lecciones: con qué lección abrió, o `null` si está cerrado.
  const [leccionInicial, setLeccionInicial] = useState<number | null>(null)
  const lecciones = leccionesPara(partes)
  const [vistas, setVistas] = useState<string[]>(() => leccionesVistas(almacenLocal(), tenantId, usuarioId))
  // Si cambia la persona sin que el layout se desmonte, se lee lo suyo.
  const [leidoPara, setLeidoPara] = useState(quien)
  if (leidoPara !== quien) {
    setLeidoPara(quien)
    setEstado(leerRecorrido(almacenLocal(), tenantId, usuarioId))
    setActivo(false)
    setFinal(false)
    setEligiendo(false)
    setLeccionInicial(null)
    setVistas(leccionesVistas(almacenLocal(), tenantId, usuarioId))
  }

  // LO VISTO EN OTRO EQUIPO TAMBIÉN CUENTA (19-10-2026): se trae del servidor y
  // se junta con lo de este navegador; lo que estaba solo acá se sube. Si el
  // servidor no contesta (uno de antes, sin red), queda lo de acá.
  useEffect(() => {
    if (user === null) return
    let vigente = true
    usuariosApi
      .misLecciones()
      .then((delServidor) => {
        if (!vigente) return
        const { todas, porSubir } = juntarLecciones(leccionesVistas(almacenLocal(), tenantId, usuarioId), delServidor)
        for (const parte of todas) marcarVista(almacenLocal(), tenantId, usuarioId, parte)
        setVistas(todas)
        for (const parte of porSubir) void usuariosApi.anotarLeccion(parte).catch(() => undefined)
      })
      .catch(() => undefined)
    return () => {
      vigente = false
    }
  }, [user, tenantId, usuarioId])

  function cambiar(nuevo: EstadoDelRecorrido) {
    setEstado(nuevo)
    if (user !== null) guardarRecorrido(almacenLocal(), tenantId, usuarioId, nuevo)
  }

  /* --- La primera vez ---------------------------------------------------- */

  // "ANOTA ESTOS DATOS" VA PRIMERO. Recién creado el negocio, el Resumen le
  // pide anotar con qué entra mañana; mientras esa tarjeta está, la
  // bienvenida espera. Se mira de nuevo al cambiar de pantalla y, mientras
  // esté, cada un rato: la tarjeta se va con un botón, sin navegar.
  const [hayDatos, setHayDatos] = useState(() => hayDatosParaEntrar(almacenLocal()))
  const ofrecible =
    user !== null && debeOfrecerse(estado) && !activo && !final && !eligiendo && leccionInicial === null && partes.length > 0
  useEffect(() => {
    setHayDatos(hayDatosParaEntrar(almacenLocal()))
  }, [pathname])
  useEffect(() => {
    if (!ofrecible || !hayDatos) return
    const id = window.setInterval(() => setHayDatos(hayDatosParaEntrar(almacenLocal())), 1500)
    return () => window.clearInterval(id)
  }, [ofrecible, hayDatos])
  // Con el plan vencido o suspendido no se puede vender: no es momento de
  // invitar a aprender a vender. Sin saber el plan todavía, se ofrece.
  const puedeOperar = plan === null || plan.puedeOperar
  const enVender = pathname === '/pos'
  const bienvenida = ofrecible && puedeOperar && !hayDatos && !enVender
  const ofrecerEnElMostrador = ofrecible && puedeOperar && !hayDatos && enVender

  const api: ApiDelRecorrido = {
    partes,
    estado,
    activo,
    minutos: minutosDelRecorrido(partes),
    ofrecerEnElMostrador,
    empezar() {
      if (partes.length === 0) return
      cambiar(empezarDesdeCero(partes))
      setFinal(false)
      setActivo(true)
    },
    seguir() {
      if (partes.length === 0) return
      cambiar(normalizar({ ...estado, estado: 'en_curso' }, partes))
      setFinal(false)
      setActivo(true)
    },
    siguiente() {
      const nuevo = elQueSigue(estado, partes)
      cambiar(nuevo)
      if (nuevo.estado === 'terminado') {
        setActivo(false)
        setFinal(true)
      }
    },
    atras() {
      cambiar(anterior(estado, partes))
    },
    saltar() {
      cambiar({ ...estado, estado: 'saltado' })
      setActivo(false)
      toast('Listo. Cuando quieras verlo, está en el menú: Aprende a usarlo.')
    },
    cerrar() {
      setActivo(false)
      toast('Quedó en pausa. Sigue donde quedaste desde Aprende a usarlo, en el menú.')
    },
    ahoraNo() {
      cambiar({ ...estado, estado: 'saltado' })
    },
    elegir() {
      if (partes.length === 0) return
      setFinal(false)
      setEligiendo(true)
    },
    lecciones,
    verLecciones() {
      if (lecciones.length === 0) return
      setEligiendo(false)
      setFinal(false)
      setActivo(false)
      setLeccionInicial(leccionParaEmpezar(lecciones, vistas))
    },
  }

  // DESDE LA VENTANA DE LOS DOS CAMINOS. La primera vez, elegir los videos
  // también cuenta como "ya se le ofreció": la bienvenida no vuelve sola, y
  // la linterna sigue esperando en el menú.
  function elegirPantalla() {
    setEligiendo(false)
    if (estado.estado === 'en_curso') api.seguir()
    else api.empezar()
  }
  function elegirVideos() {
    if (debeOfrecerse(estado)) cambiar({ ...estado, estado: 'saltado' })
    api.verLecciones()
  }
  const donde = estado.estado === 'en_curso' ? pasoActual(normalizar(estado, partes), partes) : null
  const minutos = minutosDelRecorrido(partes)
  const caminoPantalla = {
    titulo: donde !== null ? 'Seguir en tu propia pantalla' : 'En tu propia pantalla',
    detalle:
      donde !== null
        ? `Vas en la parte ${donde.parte.numero} de ${partes.length}. Sigues donde quedaste.`
        : `Te mostramos cada cosa donde está, paso a paso. ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'}.`,
  }
  const siguienteVideo = leccionParaEmpezar(lecciones, vistas)
  const yaVioAlguna = lecciones.some((l) => vistas.includes(l.parte))
  const caminoVideos =
    lecciones.length === 0
      ? null
      : {
          titulo: 'Mirando videos cortos',
          detalle:
            yaVioAlguna && siguienteVideo > 0
              ? `Vas en el video ${siguienteVideo + 1} de ${lecciones.length}.`
              : `${lecciones.length} ${lecciones.length === 1 ? 'video' : 'videos'} de medio minuto, uno por parte.`,
        }

  /* --- El paso que está a la vista ------------------------------------- */

  const enCurso = activo ? normalizar(estado, partes) : null
  const actual = enCurso !== null ? pasoActual(enCurso, partes) : null
  const idDelPaso = actual !== null ? `${actual.parte.id}/${actual.paso.id}` : null
  const rutaDelPaso = actual?.paso.ruta ?? null
  const cajon = actual?.paso.abrirGrupo ?? null
  const enElMenu = actual?.paso.enElMenu ?? false
  // CUÁNTO ESPERAR LO QUE SE ILUMINA. Si el paso cambia de pantalla, la nueva
  // tarda en bajar y en traer sus datos. Si es la que ya está a la vista, lo
  // que no está no va a llegar (la caja cerrada no tiene "Cerrar la caja"), y
  // hacer esperar dos segundos y medio a oscuras en cada paso sería un castigo.
  // Lo poco que se espera igual alcanza para que entre el cajón del menú.
  const esperaMaxima = rutaDelPaso !== null && pathname !== rutaDelPaso ? 2500 : 600

  // A LA PANTALLA DEL PASO, UNA VEZ POR PASO. Si la persona vuelve atrás con el
  // botón del navegador no se la trae de vuelta a la fuerza, y si la pantalla
  // la rebota (le sacaron el permiso) no se entra en un ir y venir sin fin: el
  // globo va al centro y el recorrido sigue.
  const navegadoPara = useRef<string | null>(null)
  useEffect(() => {
    if (idDelPaso === null) {
      navegadoPara.current = null
      return
    }
    if (navegadoPara.current === idDelPaso) return
    navegadoPara.current = idDelPaso
    if (rutaDelPaso !== null && pathname !== rutaDelPaso) navigate(rutaDelPaso)
  }, [idDelPaso, rutaDelPaso, pathname, navigate])

  // El grupo del menú que muestra este paso, y en el teléfono el cajón del menú.
  useEffect(() => {
    alPedirCajon(cajon)
  }, [cajon, alPedirCajon])
  useEffect(() => {
    if (idDelPaso === null || esPantallaAncha()) return
    alPedirMenu(enElMenu)
  }, [idDelPaso, enElMenu, alPedirMenu])

  return (
    <RecorridoContext.Provider value={api}>
      {children}
      {createPortal(
        // Afuera de `#root`, que queda inerte mientras el recorrido está puesto.
        <div className="print:hidden">
          {actual !== null && enCurso !== null && idDelPaso !== null && (
            <RecorridoEnPantalla
              clave={idDelPaso}
              esperaMaxima={esperaMaxima}
              paso={actual.paso}
              etiqueta={etiquetaDelPaso(enCurso, partes) ?? { parte: '', paso: '' }}
              avance={avanceEnPorcentaje(enCurso, partes)}
              esPrimero={esElPrimerPaso(enCurso, partes)}
              esUltimo={esElUltimoPaso(enCurso, partes)}
              alSiguiente={api.siguiente}
              alAtras={api.atras}
              alSaltar={api.saltar}
              alCerrar={api.cerrar}
            />
          )}
          {final && (
            <FinDelRecorrido
              puedeVender={puedeVerLaRuta(user, '/pos', config?.modulosActivos)}
              alCerrar={() => setFinal(false)}
              alIrAVender={() => {
                setFinal(false)
                navigate('/pos')
              }}
            />
          )}
          {(bienvenida || eligiendo) && (
            <ElegirComoAprender
              primeraVez={!eligiendo}
              negocio={config?.nombreFantasia || tokens.tenant || ''}
              pantalla={caminoPantalla}
              videos={caminoVideos}
              alElegirPantalla={elegirPantalla}
              alElegirVideos={elegirVideos}
              alCerrar={eligiendo ? () => setEligiendo(false) : api.ahoraNo}
            />
          )}
          {leccionInicial !== null && (
            <ReproductorDeLecciones
              lecciones={lecciones}
              inicial={leccionInicial}
              alVer={(parte) => {
                setVistas(marcarVista(almacenLocal(), tenantId, usuarioId, parte))
                void usuariosApi.anotarLeccion(parte).catch(() => undefined)
              }}
              alCerrar={() => setLeccionInicial(null)}
            />
          )}
        </div>,
        document.body,
      )}
    </RecorridoContext.Provider>
  )
}
