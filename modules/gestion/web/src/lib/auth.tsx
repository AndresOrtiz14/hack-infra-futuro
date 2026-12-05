import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { cerrarLaSesionEnElServidor, renovarTrasUn401, tokens } from '../api/client'
import { olvidarCarrito } from './carrito-guardado'
import { olvidarLoDeLaSesion } from './al-cerrar-sesion'
import { haySesionGuardada } from './sesion-guardada'
import { olvidarPrecargas, precargar, PRECARGA_DEL_LOCAL_ACTIVO } from './precarga'
import { empezarSesionEnClaro } from './tema'
import { sucursalesApi } from '../api/sucursales'
import { estaEnLaCaja, recordarSesionDeLaCaja, sesionDeLaCaja } from './sesion-sin-internet'
import { configuracionDeHoy, traducirClavesModulo } from './claves-de-modulo'
import type { LoginResponse, Me } from '../api/types'
import { errorAlEntrar } from '../api/errores'
import {
  configApi,
  resolverEmpresa,
  aplicarAcento,
  limpiarAcento,
  SinConexionError,
  type Configuracion,
} from '../api/config'

const BASE = import.meta.env.VITE_API_URL ?? '/api'

/** Un negocio donde la cuenta de Google que entró tiene un usuario activo. */
export interface NegocioParaElegir {
  subdominio: string
  nombre: string
}

interface AuthState {
  user: Me | null
  config: Configuracion | null
  loading: boolean
  /** `empresa` es el subdominio que el usuario escribe; se resuelve al tenantId. */
  login: (empresa: string, username: string, password: string) => Promise<void>
  /**
   * Entrar con la cuenta de Google de alguien que YA es usuario. Con `empresa`
   * vacía la averigua el servidor; si esa cuenta trabaja en varias, no entra y
   * devuelve la lista para que la persona elija.
   */
  loginPorCorreo: (email: string, password: string, subdominio?: string) => Promise<NegocioParaElegir[]>
  loginConGoogle: (empresa: string, idToken: string) => Promise<NegocioParaElegir[]>
  logout: () => void
  /** Recarga la config del tenant (colores, terminología) sin salir y volver a entrar. */
  refrescarConfig: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

async function fetchMe(reintentar = true): Promise<Me | null> {
  const tokenUsado = tokens.access
  if (!tokenUsado) return null
  try {
    const res = await fetch(`${BASE}/auth/me`, {
      headers: { Authorization: `Bearer ${tokenUsado}` },
    })
    // LA LLAVE DE 8 HORAS VENCIDA NO ES UNA SESIÓN VENCIDA. Al abrir el
    // sistema al otro día, `/auth/me` volvía con 401 y la persona caía en
    // "Hola de nuevo" aunque su renovación (7 días) seguía sirviendo: este
    // pedido no pasaba por `api`, que es el que renueva. Ahora renueva y repite.
    if (res.status === 401 && reintentar && (await renovarTrasUn401(tokenUsado))) return fetchMe(false)
    if (!res.ok) {
      // El servidor caído (5xx) no dice que la sesión no sirva: en la caja, como sin internet.
      return res.status >= 500 && estaEnLaCaja() ? (sesionDeLaCaja(tokens.tenant, true)?.me ?? null) : null
    }
    const me = (await res.json()) as Me
    // Con las claves de hoy, aunque el servidor sea uno de antes del 24-10-2026.
    const conClavesDeHoy = { ...me, modulos: traducirClavesModulo(me.modulos ?? []) }
    if (estaEnLaCaja()) recordarSesionDeLaCaja({ me: conClavesDeHoy }, tokens.tenant)
    return conClavesDeHoy
  } catch {
    // Sin internet, la caja instalada sigue con lo último que se supo (ver
    // `sesion-sin-internet`); el resto del sistema, como siempre.
    return estaEnLaCaja() ? (sesionDeLaCaja(tokens.tenant, tokens.access !== null)?.me ?? null) : null
  }
}

async function fetchConfig(): Promise<Configuracion | null> {
  try {
    const c = configuracionDeHoy(await configApi.get())
    aplicarAcento(c.colorPrimario)
    if (estaEnLaCaja()) recordarSesionDeLaCaja({ config: c }, tokens.tenant)
    return c
  } catch {
    const guardada = estaEnLaCaja() ? (sesionDeLaCaja(tokens.tenant, tokens.access !== null)?.config ?? null) : null
    if (guardada !== null) aplicarAcento(guardada.colorPrimario)
    return guardada
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null)
  const [config, setConfig] = useState<Configuracion | null>(null)
  // SIN SESIÓN GUARDADA NO HAY NADA QUE ESPERAR: el visitante de higestio.com
  // ve la vitrina desde el primer dibujo, que es lo que trae el HTML
  // prerenderizado y lo que React tiene que encontrar al hidratarlo. Con
  // sesión se espera a `/auth/me` como siempre: el que ya compró no ve la
  // vitrina ni un instante (ver `Ruteo` en App.tsx).
  const [loading, setLoading] = useState(haySesionGuardada)

  useEffect(() => {
    // LOS TRES A LA VEZ, no uno detrás del otro (ver `lib/precarga`): quién
    // eres, la configuración del negocio y el local activo solo necesitan la
    // sesión. El local lo toma `SucursalProvider` cuando se monta.
    if (tokens.access) precargar(PRECARGA_DEL_LOCAL_ACTIVO, () => sucursalesApi.activa())
    const config = tokens.access ? fetchConfig() : Promise.resolve(null)
    void Promise.all([fetchMe(), config]).then(([m, c]) => {
      setUser(m)
      if (m) setConfig(c)
      setLoading(false)
    })
  }, [])

  async function login(empresa: string, username: string, password: string) {
    await entrar(empresa, '/auth/login', { username, password }, 'Usuario o clave incorrectos')
  }

  /**
   * ENTRAR CON GOOGLE.
   *
   * SIN EMPRESA, LA AVERIGUA EL SERVIDOR. Si Google ya dijo quién eres, pedirte
   * además el nombre de tu empresa es pedirte un dato que el sistema puede
   * deducir. Si esa cuenta trabaja en más de un negocio no entra a ninguno:
   * devuelve la lista para que elijas, porque acertar de casualidad y meterte
   * al negocio equivocado es peor que preguntarte.
   *
   * Con empresa escrita se comporta como el login de siempre y entra ahí.
   *
   * El mensaje de error es a propósito el mismo que da el servidor para todos
   * los casos (no eres usuario de ese negocio, estás desactivado, tu correo no
   * está confirmado por Google): distinguirlos le diría a cualquiera, probando
   * correos, quién trabaja en cada negocio.
   */
  /**
   * ENTRAR CON EL CORREO, sin escribir la empresa: el servidor la averigua, y solo
   * la revela si la contraseña calza. Devuelve los negocios entre los que elegir
   * cuando la misma clave abre más de uno.
   */
  async function loginPorCorreo(email: string, password: string, subdominio?: string): Promise<NegocioParaElegir[]> {
    return entrar('', '/auth/login-correo', { email: email.trim(), password, subdominio }, 'Usuario o clave incorrectos')
  }

  async function loginConGoogle(empresa: string, idToken: string): Promise<NegocioParaElegir[]> {
    return entrar(
      empresa,
      '/auth/google',
      { idToken },
      empresa.trim() === ''
        ? 'Esa cuenta de Google no tiene acceso a ningún negocio'
        : 'Esa cuenta de Google no tiene acceso a esta empresa',
    )
  }

  /**
   * Lo común de las dos puertas: resolver la empresa, pedir la sesión, guardarla.
   *
   * Devuelve los negocios entre los que hay que elegir, y vacío cuando ya entró.
   */
  async function entrar(
    empresa: string,
    ruta: string,
    cuerpo: unknown,
    siFalla: string,
  ): Promise<NegocioParaElegir[]> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    // Pre-auth: resolvemos el subdominio al tenantId, que viaja por X-Tenant.
    // Sin empresa no se manda, y esa ausencia ES el pedido de que la averigüe.
    const tenant = empresa.trim() === '' ? null : await resolverEmpresa(empresa.trim())
    if (tenant !== null) headers['X-Tenant'] = tenant.id

    let res: Response
    try {
      res = await fetch(`${BASE}${ruta}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(cuerpo),
      })
    } catch {
      throw new SinConexionError()
    }
    // Cada estado dice una cosa distinta, y hay que decirla distinto: 401 es la
    // clave; 429 es "probaste demasiadas veces" (con lo que dijo el servidor);
    // 409 es una regla que hay que leer, como el correo sin confirmar al entrar
    // con Google; 5xx es que el sistema no está contestando. Ver `errorAlEntrar`.
    if (!res.ok) throw await errorAlEntrar(res, siFalla)
    const data = (await res.json()) as
      | (LoginResponse & { negocio?: NegocioParaElegir })
      | { negocios: NegocioParaElegir[] }
    if ('negocios' in data) return data.negocios

    // El nombre del negocio: el que ya teníamos si la empresa se escribió, o el
    // que manda el servidor cuando la averiguó él.
    tokens.set(data.accessToken, data.refreshToken, tenant?.nombre ?? data.negocio?.nombre ?? '')
    // Sesión nueva, pantalla clara: el oscuro de la sesión anterior no se
    // hereda (ver `lib/tema`). Va acá y no al montar, porque recargar con la
    // sesión abierta no pasa por `entrar` y tiene que conservar el tema.
    empezarSesionEnClaro()
    // Si el servidor averiguó el negocio (entró con el correo o con Google), la
    // pantalla de entrar de mañana ya puede traer la empresa puesta: para quien
    // no se acuerda del nombre corto, verlo escrito y confirmado es la mitad
    // del camino.
    if (data.negocio?.subdominio) {
      try {
        localStorage.setItem('gestio.ultima.empresa', data.negocio.subdominio)
      } catch {
        /* sin almacenamiento, no pasa nada */
      }
    }
    setUser(await fetchMe())
    setConfig(await fetchConfig())
    return []
  }

  function logout() {
    // Antes de borrar la sesión, que es la que dice de qué negocio es el carrito.
    olvidarCarrito()
    olvidarLoDeLaSesion()
    // Antes de borrar la renovación, que es la que dice qué sesión se cierra.
    cerrarLaSesionEnElServidor()
    tokens.clear()
    olvidarPrecargas()
    setUser(null)
    setConfig(null)
    limpiarAcento()
  }

  async function refrescarConfig() {
    setConfig(await fetchConfig())
  }

  return (
    <AuthContext.Provider value={{ user, config, loading, login, loginPorCorreo, loginConGoogle, logout, refrescarConfig }}>
      {children}
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth fuera de AuthProvider')
  return ctx
}
