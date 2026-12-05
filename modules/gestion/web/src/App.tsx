import { BrowserRouter, Routes, Route, Navigate, Link, useLocation } from 'react-router-dom'
import { Suspense, lazy, useEffect, useLayoutEffect } from 'react'
import type { ReactNode } from 'react'
import { AuthProvider, useAuth } from './lib/auth'
import { SucursalProvider } from './lib/sucursal'
import { MODULO_POR_RUTA, avisoModuloDelNegocio, avisoSinPermiso, puedeVerLaRuta, rutaInicial } from './lib/permisos'
import { secciones } from './lib/menu'
import { useTerminos } from './lib/terminologia'
import { toast } from './lib/toast'
import { useGrabacionSegunLaRuta } from './lib/analitica'
import { pintarTema } from './lib/tema'
import { AppLayout } from './components/AppLayout'
import { Loading } from './components/ui'
import { Login } from './pages/Login'
import { Registro } from './pages/Registro'
import { OlvideMiClave } from './pages/OlvideMiClave'
import { NuevaClave } from './pages/NuevaClave'
import { VerificarCorreo } from './pages/VerificarCorreo'
import { BoletaPublica } from './pages/BoletaPublica'
import { ConsultaDeBoleta } from './pages/ConsultaDeBoleta'
import { empresaDelSubdominio } from './api/config'
import { PaginaPublica } from './paginas-publicas'
import { rutasDelGrupo, type GrupoDeContenido } from '../servidor/metadatos.js'

/**
 * CADA PANTALLA VIAJA CUANDO SE ABRE, no antes.
 *
 * Antes todo el sistema iba en un solo archivo de 626 KB: abrir el mostrador
 * en la tablet del local bajaba también la producción, los reportes y
 * las rutas de reparto, que ese cajero ni siquiera puede ver. Con la carga
 * diferida, la primera pantalla pesa lo que pesa esa pantalla.
 *
 * `Login` NO va acá: es la primera pantalla que se ve y diferirla agregaría
 * una espera justo donde no hay nada que esperar.
 *
 * El `.then` con `default` es porque las páginas se exportan por nombre y
 * `lazy` espera una exportación por defecto.
 */
/**
 * LA VITRINA VIAJA APARTE, y es la que más importa que lo haga: el cajero que
 * abre el mostrador en la tablet no tiene por qué bajar la página de ventas.
 */
const Landing = lazy(() => import('./pages/Landing').then((m) => ({ default: m.Landing })))
/** Los términos y la privacidad: públicos, se leen antes de tener cuenta (O9). */
const Terminos = lazy(() => import('./pages/Terminos').then((m) => ({ default: m.Terminos })))
const Privacidad = lazy(() => import('./pages/Privacidad').then((m) => ({ default: m.Privacidad })))
/** La página para empresas: pública, el brochure que pide un registro de proveedores. */
const Empresas = lazy(() => import('./pages/Empresas').then((m) => ({ default: m.Empresas })))
/** La página para restaurantes: pública, lleva al sistema de restaurant. */
const Restaurantes = lazy(() => import('./pages/Restaurantes').then((m) => ({ default: m.Restaurantes })))
// La cámara del celular que manda la foto de la factura: aparte, para que quien
// entra por el QR no baje el sistema entero.
const FotoDeFactura = lazy(() => import('./pages/FotoDeFactura').then((m) => ({ default: m.FotoDeFactura })))
/** La página para bajar el programa de la caja: pública, se dicta por teléfono. */
const Descargar = lazy(() => import('./pages/Descargar').then((m) => ({ default: m.Descargar })))
// LAS PÁGINAS DE CONTENIDO DE LA VITRINA (24-11-2026): cada rubro, cada
// función, cada guía y cada planilla gratis en su dirección, y los índices, los precios, los
// convenios y quiénes somos. Cada grupo es un trozo aparte: el mostrador no
// baja ni un byte de esto.
const PaginaDeRubro = lazy(() => import('./pages/PaginasDeRubro').then((m) => ({ default: m.PaginaDeRubro })))
const PaginaDeFuncion = lazy(() => import('./pages/PaginasDeFuncion').then((m) => ({ default: m.PaginaDeFuncion })))
const PaginaDeGuia = lazy(() => import('./pages/PaginasDeGuia').then((m) => ({ default: m.PaginaDeGuia })))
const PaginaDeHerramienta = lazy(() => import('./pages/PaginasDeHerramienta').then((m) => ({ default: m.PaginaDeHerramienta })))
const IndiceDeRubros = lazy(() => import('./pages/PaginasDeLaVitrina').then((m) => ({ default: m.IndiceDeRubros })))
const IndiceDelProducto = lazy(() => import('./pages/PaginasDeLaVitrina').then((m) => ({ default: m.IndiceDelProducto })))
const IndiceDeGuias = lazy(() => import('./pages/PaginasDeLaVitrina').then((m) => ({ default: m.IndiceDeGuias })))
const IndiceDeHerramientas = lazy(() => import('./pages/PaginasDeLaVitrina').then((m) => ({ default: m.IndiceDeHerramientas })))
const Precios = lazy(() => import('./pages/PaginasDeLaVitrina').then((m) => ({ default: m.Precios })))
const Convenios = lazy(() => import('./pages/PaginasDeLaVitrina').then((m) => ({ default: m.Convenios })))
const QuienesSomos = lazy(() => import('./pages/PaginasDeLaVitrina').then((m) => ({ default: m.QuienesSomos })))
const Dashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })))
const Productos = lazy(() => import('./pages/Productos').then((m) => ({ default: m.Productos })))
const Clientes = lazy(() => import('./pages/Clientes').then((m) => ({ default: m.Clientes })))
const POS = lazy(() => import('./pages/POS').then((m) => ({ default: m.POS })))
const Ventas = lazy(() => import('./pages/Ventas').then((m) => ({ default: m.Ventas })))
const Inventario = lazy(() => import('./pages/Inventario').then((m) => ({ default: m.Inventario })))
const ContarInventario = lazy(() =>
  import('./pages/ContarInventario').then((m) => ({ default: m.ContarInventario })),
)
const Traspasos = lazy(() => import('./pages/Traspasos').then((m) => ({ default: m.Traspasos })))
const Caja = lazy(() => import('./pages/Caja').then((m) => ({ default: m.Caja })))
const Gastos = lazy(() => import('./pages/Gastos').then((m) => ({ default: m.Gastos })))
const Proveedores = lazy(() => import('./pages/Proveedores').then((m) => ({ default: m.Proveedores })))
const Compras = lazy(() => import('./pages/Compras').then((m) => ({ default: m.Compras })))
const Reportes = lazy(() => import('./pages/Reportes').then((m) => ({ default: m.Reportes })))
const ParaElContador = lazy(() => import('./pages/ParaElContador').then((m) => ({ default: m.ParaElContador })))
const PrecioDelDia = lazy(() => import('./pages/PrecioDelDia').then((m) => ({ default: m.PrecioDelDia })))
const Promociones = lazy(() => import('./pages/Promociones').then((m) => ({ default: m.Promociones })))
const Servicios = lazy(() => import('./pages/Servicios').then((m) => ({ default: m.Servicios })))
const Produccion = lazy(() => import('./pages/Produccion').then((m) => ({ default: m.Produccion })))
const Encargos = lazy(() => import('./pages/Encargos').then((m) => ({ default: m.Encargos })))
const Pedidos = lazy(() => import('./pages/Pedidos').then((m) => ({ default: m.Pedidos })))
const Rutas = lazy(() => import('./pages/Rutas').then((m) => ({ default: m.Rutas })))
const Recetas = lazy(() => import('./pages/Recetas').then((m) => ({ default: m.Recetas })))
const Usuarios = lazy(() => import('./pages/Usuarios').then((m) => ({ default: m.Usuarios })))
const Bitacora = lazy(() => import('./pages/Bitacora').then((m) => ({ default: m.Bitacora })))
const NotasCredito = lazy(() => import('./pages/NotasCredito').then((m) => ({ default: m.NotasCredito })))
const NotasDebito = lazy(() => import('./pages/NotasDebito').then((m) => ({ default: m.NotasDebito })))
const Despacho = lazy(() => import('./pages/Despacho').then((m) => ({ default: m.Despacho })))
const Fiado = lazy(() => import('./pages/Fiado').then((m) => ({ default: m.Fiado })))
const Configuracion = lazy(() => import('./pages/Configuracion').then((m) => ({ default: m.Configuracion })))

/**
 * EL COBRO DEL PLAN Y LA CONSOLA (PRD del onboarding, O3 y O4). Van aparte de
 * `RUTAS` a propósito: ninguna de las dos es de un módulo del negocio. La
 * pasarela simulada es pública, como la de verdad; la consola la decide el
 * backend (`GET /plataforma/yo`) desde la propia pantalla.
 */
const Plataforma = lazy(() => import('./pages/Plataforma').then((m) => ({ default: m.Plataforma })))
const PagoSimulado = lazy(() => import('./pages/PagoSimulado').then((m) => ({ default: m.PagoSimulado })))
/**
 * LA CAJA INSTALADA: el punto de venta aparte, sin el menú del sistema. Viaja
 * en su propio trozo: el que abre el sistema no la baja, y ella no baja el
 * sistema.
 */
const CajaInstalada = lazy(() => import('./caja-instalada/CajaInstalada').then((m) => ({ default: m.CajaInstalada })))

function Protected({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <div className="grid h-full place-items-center text-gris">Cargando…</div>
  if (!user) return <Navigate to="/login" replace />
  return <>{children}</>
}

/**
 * URL que no existe.
 *
 * Antes cualquier dirección equivocada redirigía al Resumen sin decir nada, y
 * el que llegó por un enlace viejo se quedaba pensando que la pantalla se había
 * borrado. Ahora lo dice, adentro del layout, con el menú a mano para seguir.
 */
/**
 * UNA DIRECCIÓN QUE NO EXISTE.
 *
 * Va DENTRO del layout, con el menú puesto: el que se perdió sigue trabajando
 * desde acá en vez de quedar en una pantalla huérfana. Y dice cuál era la
 * dirección, porque muchas veces el enlace viejo se puede arreglar mirándola.
 *
 * Solo se ve con sesión iniciada. Sin sesión, cualquier dirección desconocida
 * lleva al ingreso, que es lo correcto: primero hay que entrar.
 */
function NoEncontrada() {
  const { pathname } = useLocation()
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <div className="text-xl font-semibold">Esta pantalla no existe</div>
      <p className="mt-2 text-sm leading-relaxed text-gris">
        No encontramos nada en <span className="font-mono text-tinta">{pathname}</span>. Puede ser un
        enlace viejo, un error de tipeo, o una pantalla que el negocio apagó en Configuración.
      </p>
      <Link
        to="/"
        className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-acento px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:brightness-110"
      >
        Ir al inicio
      </Link>
    </div>
  )
}

/** Usuario activo al que todavía no le otorgaron ningún módulo. */
function SinAcceso() {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <div className="text-lg font-medium">Todavía no tienes acceso a ninguna sección</div>
      <p className="mt-2 text-sm text-gris">
        Pídele al administrador que te habilite los módulos que necesitas.
      </p>
    </div>
  )
}

/**
 * Deja entrar solo si el módulo de la ruta está otorgado; si no, manda a la
 * primera pantalla que el usuario sí puede ver.
 *
 * Filtrar el menú no alcanzaba: el landing es `/`, así que un cajero sin
 * "Resumen" entraba igual al Resumen apenas iniciaba sesión.
 */
function PorModulo({ soloAdmin, children }: { soloAdmin?: boolean; children: ReactNode }) {
  const { user, config } = useAuth()
  const { pathname } = useLocation()
  const modulo = MODULO_POR_RUTA[pathname]
  // Lo que el negocio tiene encendido (y su plan alcanza) va antes que el
  // permiso, como en el menú: desde el 24-10-2026 el servidor tampoco deja
  // entrar al administrador a lo apagado, y entrar por un enlace guardado
  // dejaba la pantalla llena de errores.
  const delNegocio = config?.modulosActivos
  // Por la RUTA y no por su módulo: Productos abre también con Configuración
  // (ver `OTROS_MODULOS_DE_LA_RUTA`).
  const habilitado = (!soloAdmin || !!user?.esAdmin) && (!modulo || puedeVerLaRuta(user, pathname, delNegocio))
  if (habilitado) return <>{children}</>

  const destino = rutaInicial(user, delNegocio)
  // Sin destino (o si el destino es esta misma ruta) redirigir sería un bucle.
  if (!destino || destino === pathname) return <SinAcceso />
  // Lo que le falta es ser administrador, no un módulo: en Usuarios no hay
  // casilla que dé esto, así que el aviso no lo manda a pedirla.
  const porSerAdmin = !!soloAdmin && !user?.esAdmin
  // Y si la persona lo tiene pero el negocio no, tampoco se pide en Usuarios.
  const porElNegocio = !porSerAdmin && !!modulo && puedeVerLaRuta(user, pathname)
  return (
    <RebotarConAviso desde={pathname} destino={destino} soloAdmin={porSerAdmin} porElNegocio={porElNegocio} />
  )
}

/**
 * LO QUE NO ES DEL SISTEMA VA CLARO SIEMPRE: la boleta del comprador y las
 * pantallas para entrar (el ingreso, el registro, recuperar la clave).
 *
 * El script en línea de index.html pinta oscuro antes del primer cuadro si hay
 * un token guardado, y no puede saber si la sesión sigue viva (ver `lib/tema`).
 * Adentro del sistema manda el AppLayout; afuera nadie sacaba la clase. Con la
 * sesión vencida, la app manda al ingreso sin pasar por el AppLayout, y el
 * ingreso salía oscuro. La boleta, además, tiene su propia paleta, y sus
 * grises quedaban sobre fondo negro.
 */
function SiempreClara({ children }: { children: ReactNode }) {
  useLayoutEffect(() => pintarTema('claro'), [])
  return <>{children}</>
}

/** Nombres que no están en el menú lateral de `lib/menu`. */
const NOMBRES_FUERA_DEL_MENU: Record<string, string> = {
  '/usuarios': 'Usuarios',
  '/configuracion': 'Configuración',
}

/**
 * Manda a la primera pantalla que sí puede ver, pero DICIENDO POR QUÉ: antes el
 * rebote era en silencio y parecía un botón roto (ver `avisoSinPermiso`).
 */
function RebotarConAviso({
  desde,
  destino,
  soloAdmin,
  porElNegocio = false,
}: {
  desde: string
  destino: string
  soloAdmin: boolean
  porElNegocio?: boolean
}) {
  const terminos = useTerminos()
  const nombre =
    secciones(terminos)
      .flatMap((s) => s.items)
      .find((i) => i.to === desde)?.label ?? NOMBRES_FUERA_DEL_MENU[desde]
  const aviso = porElNegocio ? avisoModuloDelNegocio(desde, nombre) : avisoSinPermiso(desde, nombre, soloAdmin)
  useEffect(() => {
    if (aviso) toast(aviso, 'error')
  }, [aviso])
  return <Navigate to={destino} replace />
}

/** El módulo de cada ruta vive en `lib/permisos.ts`, junto al del menú. */
export const RUTAS: Array<{ path: string; element: ReactNode; soloAdmin?: boolean }> = [
  { path: '/', element: <Dashboard /> },
  { path: '/pos', element: <POS /> },
  { path: '/productos', element: <Productos /> },
  { path: '/clientes', element: <Clientes /> },
  { path: '/ventas', element: <Ventas /> },
  { path: '/notas-credito', element: <NotasCredito /> },
  { path: '/notas-debito', element: <NotasDebito /> },
  { path: '/despacho', element: <Despacho /> },
  { path: '/inventario', element: <Inventario /> },
  { path: '/inventario/contar', element: <ContarInventario /> },
  { path: '/inventario/traspasos', element: <Traspasos /> },
  { path: '/caja', element: <Caja /> },
  { path: '/fiado', element: <Fiado /> },
  { path: '/gastos', element: <Gastos /> },
  { path: '/proveedores', element: <Proveedores /> },
  { path: '/compras', element: <Compras /> },
  { path: '/reportes', element: <Reportes /> },
  { path: '/contador', element: <ParaElContador /> },
  { path: '/promociones', element: <Promociones /> },
  { path: '/servicios', element: <Servicios /> },
  { path: '/precio-del-dia', element: <PrecioDelDia /> },
  { path: '/produccion', element: <Produccion /> },
  { path: '/encargos', element: <Encargos /> },
  { path: '/pedidos', element: <Pedidos /> },
  { path: '/rutas', element: <Rutas /> },
  // Recetas abre el mismo editor que la ficha del producto.
  { path: '/recetas', element: <Recetas /> },
  { path: '/usuarios', element: <Usuarios />, soloAdmin: true },
  { path: '/bitacora', element: <Bitacora />, soloAdmin: true },
  { path: '/configuracion', element: <Configuracion /> },
]

/**
 * QUÉ HAY EN LA RAÍZ.
 *
 * Depende de quién llegue, y son dos personas distintas:
 *
 * - En `higestio.com`, sin sesión, llega alguien que todavía no es cliente. Ahí
 *   la raíz es la vitrina del producto.
 * - En `minimarket.higestio.com`, o ya con sesión abierta, llega el comerciante
 *   a trabajar. Ahí la raíz es su Resumen, como siempre.
 *
 * Mientras la sesión se está resolviendo NO se muestra la vitrina: si no, el
 * que entra todas las mañanas vería medio segundo de publicidad de un producto
 * que ya compró.
 *
 * Y LO MISMO EN CADA DIRECCIÓN QUE ES DE LOS DOS. Desde el 24-11-2026 la
 * vitrina vende el fiado en `/fiado`, que es también la pantalla del fiado. Con
 * dos rutas iguales el router se queda con la primera, y la de la vitrina va
 * arriba: el comerciante tocaba Fiado en el menú y le salía la publicidad del
 * fiado. Así que una página de la vitrina con la dirección de una pantalla del
 * sistema existe solo para el que llega a higestio.com sin sesión, igual que
 * la raíz.
 */
function Ruteo() {
  const { user, loading } = useAuth()
  const enLaVitrina = empresaDelSubdominio() === null && !loading && user === null
  // Las pantallas de la clave y la boleta pública no se graban (ver `lib/analitica`).
  useGrabacionSegunLaRuta(useLocation().pathname)

  return <Routes>{rutasDelSitio(enLaVitrina)}</Routes>
}

/** Las direcciones del sistema, que la vitrina no le puede quitar al que tiene sesión. */
const PANTALLAS_DEL_SISTEMA = new Set(RUTAS.map((r) => r.path))

/**
 * TODAS LAS RUTAS, según si el que llegó está en la vitrina (ver `Ruteo`). Van
 * aparte del componente para que un test le pregunte al mismo router quién
 * atiende cada dirección (`ruteo.test.ts`).
 */
export function rutasDelSitio(enLaVitrina: boolean) {
  const deLaVitrina = (grupo: GrupoDeContenido) =>
    rutasDelGrupo(grupo).filter((ruta) => enLaVitrina || !PANTALLAS_DEL_SISTEMA.has(ruta))

  return (
    <>
      <Route path="/login" element={<SiempreClara><Login /></SiempreClara>} />
      {/* Pública, como el login: es la puerta de entrada de un cliente nuevo. */}
      <Route path="/registro" element={<SiempreClara><Registro /></SiempreClara>} />
      {/* PÚBLICAS: lo que se acepta al registrarse. El registro las abre en otra
          pestaña, así que no pueden pedir sesión ni cambiar de nombre. */}
      <Route path="/terminos" element={<PaginaPublica><Terminos /></PaginaPublica>} />
      <Route path="/privacidad" element={<PaginaPublica><Privacidad /></PaginaPublica>} />
      <Route path="/empresas" element={<PaginaPublica><Empresas /></PaginaPublica>} />
      <Route path="/sistema-para-restaurantes" element={<PaginaPublica><Restaurantes /></PaginaPublica>} />
      {/* Su dirección de antes (hasta el 24-11-2026). El servidor la redirige
          con un 301; esto cubre al que llega navegando dentro de la página. */}
      <Route path="/restaurantes" element={<Navigate to="/sistema-para-restaurantes" replace />} />
      <Route path="/descargar" element={<PaginaPublica><Descargar /></PaginaPublica>} />
      <Route path="/rubros" element={<PaginaPublica><IndiceDeRubros /></PaginaPublica>} />
      <Route path="/producto" element={<PaginaPublica><IndiceDelProducto /></PaginaPublica>} />
      <Route path="/guias" element={<PaginaPublica><IndiceDeGuias /></PaginaPublica>} />
      <Route path="/herramientas" element={<PaginaPublica><IndiceDeHerramientas /></PaginaPublica>} />
      <Route path="/precios" element={<PaginaPublica><Precios /></PaginaPublica>} />
      <Route path="/convenios" element={<PaginaPublica><Convenios /></PaginaPublica>} />
      <Route path="/quienes-somos" element={<PaginaPublica><QuienesSomos /></PaginaPublica>} />
      {deLaVitrina('rubros').map((ruta) => (
        <Route key={ruta} path={ruta} element={<PaginaPublica><PaginaDeRubro ruta={ruta} /></PaginaPublica>} />
      ))}
      {deLaVitrina('funciones').map((ruta) => (
        <Route key={ruta} path={ruta} element={<PaginaPublica><PaginaDeFuncion ruta={ruta} /></PaginaPublica>} />
      ))}
      {deLaVitrina('guias').map((ruta) => (
        <Route key={ruta} path={ruta} element={<PaginaPublica><PaginaDeGuia ruta={ruta} /></PaginaPublica>} />
      ))}
      {deLaVitrina('herramientas').map((ruta) => (
        <Route key={ruta} path={ruta} element={<PaginaPublica><PaginaDeHerramienta ruta={ruta} /></PaginaPublica>} />
      ))}
      {/* PÚBLICAS A LA FUERZA: son las pantallas de quien NO puede entrar.
          Las dos últimas son el destino de los enlaces que salen por correo
          (`/nueva-clave?t=` y `/verificar-correo?t=`); si dejaran de existir o
          cambiaran de nombre, esos correos quedarían apuntando a un 404. */}
      <Route path="/olvide-mi-clave" element={<SiempreClara><OlvideMiClave /></SiempreClara>} />
      <Route path="/nueva-clave" element={<SiempreClara><NuevaClave /></SiempreClara>} />
      <Route path="/verificar-correo" element={<SiempreClara><VerificarCorreo /></SiempreClara>} />
      {/* La consulta pública del documento: el comprador llega con el enlace,
          sin cuenta y sin subdominio. Es requisito de la declaración de
          cumplimiento ante el SII, así que la ruta no puede cambiar de nombre. */}
      {/* La puerta de entrada va ANTES: sin id, esta dirección caía en el login,
          y es la que se declara ante el SII y se imprime en cada boleta. */}
      <Route path="/boleta" element={<SiempreClara><ConsultaDeBoleta /></SiempreClara>} />
      <Route path="/boleta/:id" element={<SiempreClara><BoletaPublica /></SiempreClara>} />
      {/* El QR de fotos de facturas que el negocio pega junto a la caja: sin
          cuenta, el que recibe al camión saca la foto y llega a Compras. */}
      <Route
        path="/foto/:llave"
        element={
          <SiempreClara>
            <Suspense fallback={<Loading />}>
              <FotoDeFactura />
            </Suspense>
          </SiempreClara>
        }
      />
      <Route
        path="/pago-simulado"
        element={
          <Suspense fallback={<Loading />}>
            <PagoSimulado />
          </Suspense>
        }
      />
      {/* La vitrina, los términos y la privacidad llegan prerenderizados a
          higestio.com: su envoltura es la misma del build (ver
          `paginas-publicas.tsx`), o el HTML del servidor no calza al hidratar. */}
      {/* La caja instalada pide sesión igual que el sistema, pero va FUERA del
          AppLayout: tiene su propio marco, sin menú lateral. Ojo, `/caja` es
          otra pantalla (la Caja del sistema). */}
      <Route
        path="/caja-instalada/*"
        element={
          <Protected>
            <SucursalProvider>
              <Suspense fallback={<Loading />}>
                <CajaInstalada />
              </Suspense>
            </SucursalProvider>
          </Protected>
        }
      />
      {enLaVitrina && (
        <Route
          path="/"
          element={
            <PaginaPublica>
              <Landing />
            </PaginaPublica>
          }
        />
      )}
      {/* El `id` es como `ruteo.test.ts` reconoce lo que atiende el sistema. */}
      <Route
            id="sistema"
            element={
              <Protected>
                {/* Adentro de Protected: sin sesión no hay local que resolver. */}
                <SucursalProvider>
                  <AppLayout />
                </SucursalProvider>
              </Protected>
            }
          >
            {RUTAS.map((r) => (
              <Route
                key={r.path}
                path={r.path}
                element={
                  <PorModulo soloAdmin={r.soloAdmin}>
                    {/* La espera de la pantalla que se está bajando. El menú y
                        la cabecera ya están puestos: solo parpadea el área de
                        contenido. */}
                    <Suspense fallback={<Loading />}>{r.element}</Suspense>
                  </PorModulo>
                }
              />
            ))}
            {/* La consola de la plataforma: sin `PorModulo`, no es de ningún
                módulo del negocio. */}
            <Route
              path="/plataforma"
              element={
                <Suspense fallback={<Loading />}>
                  <Plataforma />
                </Suspense>
              }
            />
            {/* Cualquier otra dirección, ya adentro de la sesión. Sin sesión,
                `Protected` la manda igual al inicio de sesión. */}
            <Route path="*" element={<NoEncontrada />} />
          </Route>
    </>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Ruteo />
      </BrowserRouter>
    </AuthProvider>
  )
}
