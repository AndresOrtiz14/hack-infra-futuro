import { http } from './client'

export type EstadoTraspaso = 'borrador' | 'enviado' | 'recibido' | 'recibido_con_diferencias' | 'anulado'

export interface LineaDeTraspaso {
  numeroLinea: number
  productoId: string
  codigo: string | null
  descripcion: string
  unidad: string
  enviada: number
  /** `null` mientras no se recibe. */
  recibida: number | null
  /** El costo del producto al armarlo, sin IVA. */
  costoUnitario: number | null
}

export interface PersonaDelTraspaso {
  id: string
  nombre: string | null
}

export interface Traspaso {
  id: string
  numero: number
  estado: EstadoTraspaso
  origen: { id: string; nombre: string | null; direccion: string | null }
  destino: { id: string; nombre: string | null; direccion: string | null }
  nota: string | null
  creadoEl: string
  creadoPor: PersonaDelTraspaso | null
  enviadoEl: string | null
  enviadoPor: PersonaDelTraspaso | null
  recibidoEl: string | null
  recibidoPor: PersonaDelTraspaso | null
  anuladoEl: string | null
  anuladoPor: PersonaDelTraspaso | null
  lineas: LineaDeTraspaso[]
  unidades: number
  costo: number
}

/** `ya-estaba`: alguien lo hizo antes (o el doble toque). No es error. */
export interface RespuestaDelTraspaso {
  resultado: 'hecho' | 'ya-estaba'
  traspaso: Traspaso | null
}

export interface EnCamino {
  productoId: string
  cantidad: number
  traspasos: number
}

/** Un local abierto del negocio, como lo necesita el traspaso. */
export interface LocalDelTraspaso {
  id: string
  nombre: string | null
  direccion: string | null
}

export const traspasosApi = {
  /** Todos los locales abiertos: quien no es admin solo tiene el suyo en `/sucursales/activa`. */
  locales: () => http.get<LocalDelTraspaso[]>('/traspasos/locales'),
  listar: (ver: 'abiertos' | 'por-recibir' | 'todos' = 'abiertos') =>
    http.get<Traspaso[]>(`/traspasos?ver=${ver}`),
  uno: (id: string) => http.get<Traspaso>(`/traspasos/${id}`),
  cuantosPorRecibir: () => http.get<{ cantidad: number }>('/traspasos/por-recibir/cuantos'),
  enCamino: () => http.get<EnCamino[]>('/traspasos/en-camino'),
  crear: (body: {
    origenId?: string
    destinoId: string
    lineas: Array<{ productoId: string; cantidad: number }>
    nota?: string
    claveIdempotencia: string
  }) => http.post<RespuestaDelTraspaso>('/traspasos', body),
  enviar: (id: string) => http.post<RespuestaDelTraspaso>(`/traspasos/${id}/enviar`),
  enviarYRecibir: (id: string) => http.post<RespuestaDelTraspaso>(`/traspasos/${id}/enviar-y-recibir`),
  recibir: (id: string, lineas: Array<{ numeroLinea: number; recibida: number }>) =>
    http.post<RespuestaDelTraspaso>(`/traspasos/${id}/recibir`, { lineas }),
  /**
   * Anular. Si ya salió, el servidor pide la clave de un administrador
   * (`TRASPASO_ANULAR_PIDE_CLAVE`); un servidor de antes la ignora.
   */
  anular: (id: string, claveAdmin?: string) =>
    http.post<RespuestaDelTraspaso>(`/traspasos/${id}/anular`, claveAdmin ? { claveAdmin } : undefined),
}
