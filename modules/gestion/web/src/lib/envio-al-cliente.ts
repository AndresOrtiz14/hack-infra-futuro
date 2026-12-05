import type { EnvioAlCliente } from '../api/dte'
import { fechaHora } from './format'

/** Lo que muestra la venta sobre la factura que se le manda al cliente. */
export interface QueMostrarDelEnvio {
  texto: string
  /** `bien` salió; `aviso` falta algo que el comerciante puede arreglar; `espera` todavía no toca. */
  tono: 'bien' | 'aviso' | 'espera'
  /** Si hay que pedir el correo de intercambio en la misma venta. */
  pideCorreo: boolean
  /** Si se ofrece mandarlo (de nuevo). */
  puedeMandar: boolean
  /** El texto del botón. */
  boton: string
}

/**
 * QUÉ DECIR DE LA FACTURA QUE SE LE MANDA AL CLIENTE.
 *
 * La ley obliga a mandarle el XML a su correo de intercambio. Sale solo cuando
 * el SII la acepta; si falta el correo, se pide acá mismo, y si el cliente dice
 * que no le llegó, se vuelve a mandar. `null` cuando no hay nada que mostrar
 * (la boleta, lo del consumidor final, o un servidor anterior).
 */
export function queMostrarDelEnvio(envio: EnvioAlCliente | null, aceptadaPorElSii: boolean): QueMostrarDelEnvio | null {
  if (envio === null || !envio.corresponde) return null

  if (envio.estado === 'enviado') {
    return {
      texto: `Se le mandó al cliente a ${envio.correo ?? 'su correo'}${envio.enviadoEn ? ` el ${fechaHora(envio.enviadoEn)}` : ''}, con el XML y el PDF.`,
      tono: 'bien',
      pideCorreo: false,
      puedeMandar: true,
      boton: 'Volver a mandar',
    }
  }
  if (envio.estado === 'sin_correo' || (envio.estado !== 'fallo' && aceptadaPorElSii && envio.correoSugerido === null)) {
    return {
      texto: 'Falta el correo de intercambio del cliente. Escríbelo y se lo mandamos; queda guardado en su ficha.',
      tono: 'aviso',
      pideCorreo: true,
      puedeMandar: true,
      boton: 'Guardar y mandar',
    }
  }
  if (envio.estado === 'fallo') {
    return {
      texto: `No se le pudo mandar al cliente. ${envio.motivo ?? ''}`.trim(),
      tono: 'aviso',
      pideCorreo: false,
      puedeMandar: true,
      boton: 'Volver a intentar',
    }
  }
  if (!aceptadaPorElSii) {
    return {
      texto: `Se le manda al cliente apenas el SII la acepte${envio.correoSugerido ? `, a ${envio.correoSugerido}` : ''}.`,
      tono: 'espera',
      pideCorreo: false,
      puedeMandar: false,
      boton: '',
    }
  }
  // Aceptada, con correo, y sin intento anotado (se aceptó antes de que esto existiera).
  return {
    texto: `Todavía no se le manda al cliente. Saldría a ${envio.correoSugerido ?? 'su correo'}.`,
    tono: 'aviso',
    pideCorreo: false,
    puedeMandar: true,
    boton: 'Mandar ahora',
  }
}

/** Un correo con forma de correo, para no dejar mandar uno a medio escribir. */
export function pareceCorreo(texto: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(texto.trim())
}
