import { cantidad } from './format'
import { mensajeDeRespuesta, textoDelServidor } from '../api/errores'

/**
 * LA CANTIDAD DE UN RENGLÓN EN LA CONSULTA PÚBLICA: "× 0,5".
 *
 * Con coma, como en el resto del sistema: "× 0.5" en Chile se lee como
 * quinientos. Una unidad no se escribe, que es lo que se ve en cualquier
 * boleta. El documento que viajó al SII no trae la unidad en esta consulta,
 * así que va solo el número.
 */
export function cantidadDelRenglon(n: number): string | null {
  return n === 1 ? null : `× ${cantidad(n)}`
}

/**
 * LOS MONTOS DE CADA RENGLÓN SON SIN IVA: es lo que dice el documento que
 * recibió el SII. El jamón pagado a $5.995 aparecía a $5.038 sin explicación,
 * y solo el total calzaba con el papel. Se dice, en vez de recalcular un bruto
 * por renglón que no sumaría exacto contra el total.
 */
export const ENCABEZADO_DE_MONTOS = 'Sin IVA'

/**
 * QUÉ SE LE DICE AL COMPRADOR CUANDO LA CONSULTA NO TRAE EL DOCUMENTO.
 *
 * La consulta es pública y tiene un tope de pedidos por minuto. Antes
 * cualquier respuesta que no fuera el documento decía "No encontramos este
 * documento", y el que había escaneado la boleta varias veces seguidas creía
 * que su boleta no existía. El 429 dice la verdad: hay que esperar un poco.
 */
export type ConsultaFallida = { tipo: 'no_encontrada' } | { tipo: 'espera'; mensaje: string }

export function siLaConsultaFalla(status: number, cuerpo: unknown): ConsultaFallida {
  if (status === 429) return { tipo: 'espera', mensaje: mensajeDeRespuesta(429, textoDelServidor(cuerpo)) }
  return { tipo: 'no_encontrada' }
}
