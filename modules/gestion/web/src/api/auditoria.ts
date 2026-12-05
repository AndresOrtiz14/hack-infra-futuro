import { api, http } from './client'

/**
 * LA BITÁCORA: quién hizo qué y cuándo.
 *
 * La escribe solo el servidor (al anular una venta, sacar plata, ajustar el
 * stock...) y es append only: se consulta, nunca se edita ni se borra. Se lee
 * de dos formas: pegada a una ficha ("Ver quién lo tocó") o entera, en la
 * pantalla Bitácora, que es solo del administrador.
 */
export interface RegistroDeAuditoria {
  id: string
  accion: string
  /** La clave fina de lo que pasó ('venta.anulada', 'caja.retiro'). Vacía en filas viejas. */
  que?: string | null
  /** Lo que pasó en palabras, puesto por el servidor (24-10-2026). Falta con el servidor de antes. */
  titulo?: string | null
  entidad?: string
  objetoId?: string | null
  usuarioId: string | null
  /** El nombre copiado cuando pasó, o "SII" para lo que no hizo una persona. */
  usuarioNombre?: string | null
  sucursalId?: string | null
  sucursalNombre?: string | null
  detalle: string
  datos?: Record<string, unknown> | null
  occurredOn: string
}

export interface FiltrosDeBitacora {
  /** AAAA-MM-DD, el día chileno entero. */
  desde?: string
  hasta?: string
  usuarioId?: string
  /** Un grupo ('caja') o una clave exacta ('caja.retiro'). */
  que?: string
  /** Solo se aplica mirando "Todos los locales": parado en un local, manda ese. */
  sucursalId?: string
}

export interface PaginaDeBitacora {
  registros: RegistroDeAuditoria[]
  /** Para pedir lo que sigue; `null` cuando no hay más. */
  siguiente: string | null
}

/** Arma la consulta sin los filtros vacíos: un `usuarioId=` en blanco es un 400. */
export function consultaDeBitacora(filtros: FiltrosDeBitacora, cursor?: string, limite?: number): string {
  const params = new URLSearchParams()
  for (const [clave, valor] of Object.entries(filtros)) {
    if (typeof valor === 'string' && valor.trim() !== '') params.set(clave, valor.trim())
  }
  if (cursor) params.set('cursor', cursor)
  if (limite) params.set('limite', String(limite))
  const texto = params.toString()
  return texto ? `/auditoria?${texto}` : '/auditoria'
}

export const auditoriaApi = {
  /**
   * `entidad` es el tipo de objeto ('venta', 'producto'; ver `ENTIDADES` en
   * `lib/historial-de-cambios`); `objetoId` su id. `tiempoMaximoMs` corta la
   * espera: sin tope, un pedido que el servidor nunca contesta dejaba
   * "Buscando el historial" para siempre.
   */
  deObjeto: (entidad: string, objetoId: string, tiempoMaximoMs?: number) =>
    api<RegistroDeAuditoria[]>(
      `/auditoria/${encodeURIComponent(entidad)}/${encodeURIComponent(objetoId)}`,
      tiempoMaximoMs !== undefined ? { tiempoMaximoMs } : {},
    ),
  /** La bitácora entera, lo último primero, por páginas. Solo el administrador. */
  listar: (filtros: FiltrosDeBitacora, cursor?: string, limite?: number) =>
    http.get<PaginaDeBitacora>(consultaDeBitacora(filtros, cursor, limite)),
}
