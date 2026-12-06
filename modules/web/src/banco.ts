// Cliente del lado del banco (contrato del 06-12). El token vive solo en sessionStorage.
export type SolicitudBanco = 'pedido' | 'aceptado' | 'rechazado' | null

export interface FilaBanco {
  id: string
  rubro: string
  region: string
  ventasMes: number | null
  pide: { monto: number; plazoMeses: number } | null
  dudasAbiertas: number
  solicitud: SolicitudBanco
}

export interface FichaBanco {
  id: string
  rubro: string
  region: string
  generado: string
  pide: { monto: number; plazoMeses: number; paraQue?: string | null } | null
  calificacion: { global: number; tramo: string; semaforo: 'verde' | 'amarillo' | 'rojo' } | null
  areas: { area: string; puntaje: number }[]
  ventas: { fuente: string; nombre: string; promedioMes: number; meses: string[]; valores: number[] }[]
  dudas: { id: string; titulo: string; estado: string; resumen: string }[]
  fuentesCompartidas: string[]
  fuentesNoCompartidas: string[]
  solicitud: SolicitudBanco
  identidad: { razonSocial: string | null; rut: string | null; contacto: string | null; correo: string | null } | null
}

const CLAVE = 'apta.banco.token'

export class ErrorBanco extends Error {
  estado: number
  constructor(mensaje: string, estado: number) {
    super(mensaje)
    this.estado = estado
  }
}
/** El token falta o venció: la pantalla manda a /banco/entrar. */
export class SesionBancoVencida extends ErrorBanco {}
export class NoEncontrado extends ErrorBanco {}

export const hayTokenBanco = () => !!sessionStorage.getItem(CLAVE)
export const salirBanco = () => sessionStorage.removeItem(CLAVE)

async function pedir<T>(ruta: string, init: RequestInit = {}): Promise<T> {
  const token = sessionStorage.getItem(CLAVE)
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (token) headers.authorization = `Bearer ${token}`
  let r: Response
  try {
    r = await fetch(ruta, { ...init, headers })
  } catch {
    throw new ErrorBanco('No pudimos conectar con el servidor. Intenta de nuevo.', 0)
  }
  const cuerpo = await r.json().catch(() => null)
  if (r.status === 401) {
    salirBanco()
    throw new SesionBancoVencida((cuerpo && cuerpo.error) || 'Tu sesión venció. Entra de nuevo.', 401)
  }
  if (r.status === 404) throw new NoEncontrado((cuerpo && cuerpo.error) || 'No encontrado.', 404)
  if (!r.ok) throw new ErrorBanco((cuerpo && cuerpo.error) || 'Algo salió mal. Intenta de nuevo.', r.status)
  return cuerpo as T
}

export async function entrarBanco(correo: string, codigo: string): Promise<{ institucion: string }> {
  const r = await pedir<{ token: string; institucion: string }>('/api/banco/entrar', { method: 'POST', body: JSON.stringify({ correo, codigo }) })
  sessionStorage.setItem(CLAVE, r.token)
  return { institucion: r.institucion }
}

export async function buscarPymes(f: { rubro?: string; region?: string; montoMax?: number }): Promise<FilaBanco[]> {
  const q = new URLSearchParams()
  if (f.rubro) q.set('rubro', f.rubro)
  if (f.region) q.set('region', f.region)
  if (f.montoMax) q.set('montoMax', String(f.montoMax))
  const r = await pedir<{ pymes: FilaBanco[] }>(`/api/banco/pymes?${q}`)
  return r.pymes
}

export const leerFicha = (id: string) => pedir<FichaBanco>(`/api/banco/pymes/${encodeURIComponent(id)}`)

export const pedirAvanzar = (id: string) =>
  pedir<{ solicitud: SolicitudBanco }>(`/api/banco/pymes/${encodeURIComponent(id)}/avanzar`, { method: 'POST' })

// ---- Cartera del banco simulado (contrato del 06-12) ----
export interface CarteraBanco {
  banco: string
  mesCargado: string
  siguiente: string | null
  resumen: { mes: string; ingresos: number; egresos: number; neto: number; clientes: number; enAlerta: number }
  serie: { mes: string; ingresos: number; egresos: number }[]
  clientes: {
    id: string; nombre: string; rubro: string; region: string
    ingresos: number; egresos: number; neto: number; variacionIngresos: number | null; alerta: string | null
  }[]
}

export interface ClienteCartera {
  id: string; nombre: string; razonSocial: string; rut: string; rubro: string; region: string; clienteDesde: string; mesCargado: string
  meses: { mes: string; ingresos: number; egresos: number; neto: number; ventasSistema: number | null; declaradoSii: number; efectivoDepositado: number }[]
  categorias: { mes: string; ingresos: { categoria: string; monto: number }[]; egresos: { categoria: string; monto: number }[] }
  movimientos: { fecha: string; descripcion: string; monto: number; categoria: string }[]
  carpeta: { ventasSistemaPromedio: number; declaradoSiiPromedio: number; ingresosBancoPromedio: number; egresosBancoPromedio: number; cuadra: boolean; nota: string }
  alertas: string[]
}

export const leerCartera = () => pedir<CarteraBanco>('/api/banco/cartera')
export const leerCliente = (id: string) => pedir<ClienteCartera>(`/api/banco/cartera/${encodeURIComponent(id)}`)
export const cargarMes = () => pedir<{ mesCargado: string; siguiente: string | null }>('/api/banco/cartera/cargar', { method: 'POST' })
export const reiniciarCartera = () => pedir<{ mesCargado: string; siguiente: string | null }>('/api/banco/cartera/reiniciar', { method: 'POST' })
