import { http } from './client'

/**
 * QUÉ LE FALTA AL NEGOCIO PARA EMITIR, preguntado al servidor.
 *
 * Vive aparte de `fiscal.ts` a propósito: ese archivo es la cara del módulo que
 * emite y no se toca. Esto solo LEE si están los tres ingredientes (datos del
 * emisor, certificado vigente y folios); no firma, no emite y no habla con el
 * SII.
 *
 * Contrato del PRD del onboarding, O5-RF1 y O5-RF2. Si el backend cambia un
 * nombre, se cambia acá y en ningún otro lado.
 */

/** Cómo está el certificado digital del negocio. */
export type EstadoDelCertificadoFiscal = 'falta' | 'vencido' | 'vigente'

/** Lo que puede venir en `faltantes`. El orden en que se hacen vive en `lib/preparacion-fiscal`. */
export type Faltante = 'emisor' | 'certificado' | 'folios'

export interface PreparacionFiscal {
  /** `true` con los datos del emisor cargados y completos. */
  emisorCompleto: boolean
  certificado: EstadoDelCertificadoFiscal
  /** Folios disponibles por tipo de documento: `{ '39': 120, '33': 0 }`. */
  folios: Record<string, number>
  /** Tiene todo para encender la emisión. NO dice si ya está encendida. */
  listoParaEmitir: boolean
  /** Lo que falta. Se esperan los valores de `Faltante`; uno desconocido se ignora. */
  faltantes: string[]
  /**
   * `true` cuando se emite de verdad y la resolución del SII quedó en 0, la de
   * pruebas: es el porqué de que falte el emisor. Un servidor anterior no lo manda.
   */
  resolucionDePrueba?: boolean
}

/** La ruta, en un solo lugar. */
export const RUTA_PREPARACION_FISCAL = '/fiscal/preparacion'

/**
 * El código con que el servidor rechaza encender `fiscal` sin estar listo
 * (HTTP 422, con `faltantes`). El cliente HTTP hoy entrega solo el mensaje, así
 * que las pantallas no leen este código: después de un rechazo vuelven a
 * preguntar la preparación, que dice lo mismo y no depende de cómo venga el
 * cuerpo del error.
 */
export const CODIGO_FISCAL_NO_ESTA_LISTO = 'FISCAL_NO_ESTA_LISTO'

export const preparacionFiscalApi = {
  consultar: () => http.get<PreparacionFiscal>(RUTA_PREPARACION_FISCAL),
}
