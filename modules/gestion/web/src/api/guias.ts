import { abrirArchivo, bajarArchivo, http } from './client'
import type { DteDeLaVenta } from './dte'

/** Si las guías salen electrónicas al SII, como lo contesta `GET /fiscal/guias/estado`. */
export interface EstadoGuiaElectronica {
  electronica: boolean
  /** Por qué no: la emisión apagada o sin folios de guía cargados. */
  motivo: 'emision_apagada' | 'sin_folios' | null
  foliosDisponibles: number
}

/**
 * LA GUÍA DE DESPACHO ELECTRÓNICA (24-10-2026). Todo opcional: con un servidor
 * de antes las rutas no existen, y la pantalla sigue con la guía interna sin
 * decir nada nuevo.
 */
export const guiasApi = {
  /** `null` si el servidor es de antes o no contesta. Nunca lanza. */
  estado: (): Promise<EstadoGuiaElectronica | null> =>
    http.get<EstadoGuiaElectronica>('/fiscal/guias/estado').catch(() => null),
  /** La guía electrónica de un despacho o un traspaso; `null` si salió interna. Nunca lanza. */
  deUnOrigen: (origenId: string): Promise<DteDeLaVenta | null> =>
    http.get<DteDeLaVenta>(`/fiscal/guias/${origenId}`).catch(() => null),
  /** El papel de la guía electrónica, en una pestaña nueva. */
  abrirPapel: (origenId: string): Promise<void> => abrirArchivo(`/fiscal/guias/${origenId}/pdf`),
  /** El libro de guías del mes ('AAAA-MM'), en el XML del SII y firmado. */
  bajarLibro: (periodo: string, folioNotificacion?: number): Promise<void> =>
    bajarArchivo(
      `/fiscal/libro-de-guias?periodo=${encodeURIComponent(periodo)}` +
        (folioNotificacion !== undefined ? `&folioNotificacion=${folioNotificacion}` : ''),
      `libro-de-guias-${periodo}.xml`,
      'application/octet-stream',
    ),
}
