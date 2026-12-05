import { http } from './client'

/** Datos fiscales del contribuyente que emite (por tenant). */
export interface Emisor {
  rut: string
  razonSocial: string
  giro: string
  /** Códigos ACTECO del SII. */
  actividadEconomica: number[]
  direccionOrigen: string
  comunaOrigen: string
  /** 'AAAA-MM-DD', o '0' en certificación. */
  fechaResolucion: string
  numeroResolucion: number
}

export const emisorApi = {
  /** Null mientras el tenant no haya cargado sus datos. */
  get: () => http.get<Emisor | null>('/emisor'),
  guardar: (emisor: Emisor) => http.put<Emisor>('/emisor', emisor),
}
