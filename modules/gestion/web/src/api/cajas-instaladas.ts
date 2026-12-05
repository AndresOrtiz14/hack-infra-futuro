import { http } from './client'
import { rutaQueNoExiste } from './error-con-detalle'

/**
 * LAS CAJAS INSTALADAS VISTAS DESDE CONFIGURACIÓN (30-10-2026): qué folios de
 * boleta tiene apartados cada computador, y anular los que no usó el que se
 * perdió o se reinstaló.
 *
 * Archivo aparte de `api/fiscal.ts` a propósito: aquel arma lo que emite
 * documentos y no se toca; esto solo mira y anula números que la caja apartó.
 */

/** Folios seguidos de un mismo tipo: del 1201 al 1230. */
export interface RangoDeFolios {
  tipoDte: number
  desde: number
  hasta: number
}

export interface CajaInstalada {
  dispositivoId: string
  /** El local del último bloque que apartó. */
  sucursalId: string
  local: string | null
  apartados: number
  /** Los que ya llegaron al servidor en una venta. */
  usados: number
  sinUsar: number
  anulados: number
  rangosSinUsar: RangoDeFolios[]
  rangosAnulados: RangoDeFolios[]
  ultimoApartadoEn: string
  /** La última venta con un folio de esta caja que llegó al servidor; null si nunca. */
  ultimoUsoEn: string | null
}

export interface FoliosDeLaCajaAnulados {
  dispositivoId: string
  /** Cuántos se anularon esta vez: repetirlo da cero. */
  anulados: number
  rangos: RangoDeFolios[]
  /** El día chileno (AAAA-MM-DD) en que quedan anotados. */
  dia: string
  motivo: string
}

export const cajasInstaladasApi = {
  /** `null` si el servidor todavía no tiene esta ruta: la sección no aparece. */
  listar: () =>
    http.get<CajaInstalada[]>('/fiscal/folios/de-la-caja/cajas').catch((e: unknown) => {
      if (rutaQueNoExiste(e)) return null
      throw e
    }),

  /**
   * Anula TODOS los folios sin usar de esa caja. Pide la clave de un
   * administrador (409 `CLAVE_INCORRECTA` si no es). No se deshace.
   */
  anular: (pedido: { dispositivoId: string; clave: string; motivo?: string }) =>
    http.post<FoliosDeLaCajaAnulados>('/fiscal/folios/de-la-caja/anular', pedido),
}
