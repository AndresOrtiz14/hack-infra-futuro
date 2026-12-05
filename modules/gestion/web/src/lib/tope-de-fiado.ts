import { clp } from './format'

export interface LecturaDelTope {
  texto: string
  /** Rojo si ya no se le puede fiar más; ámbar si le queda poco. */
  tono: '' | 'text-alerta' | 'text-error'
}

/**
 * CUÁNTO LE QUEDA POR FIAR, AL LADO DE LO QUE DEBE.
 *
 * El tope se carga en el cliente y el mostrador frena la venta que lo pasa,
 * pero en Fiado no se veía: "ya te debe mucho" se conversaba sin el dato
 * adelante. `null` cuando no tiene tope o no debe nada.
 */
export function lecturaDelTope(debe: number, tope: number | null | undefined): LecturaDelTope | null {
  if (tope == null || debe <= 0) return null
  // Tope cero es "a este no se le fía", no "pasó su tope de $0".
  if (tope === 0) return { texto: 'no se le fía', tono: 'text-error' }
  if (debe >= tope) return { texto: `llegó a su tope de ${clp(tope)}`, tono: 'text-error' }
  if (debe >= tope * 0.8) return { texto: `cerca de su tope de ${clp(tope)}`, tono: 'text-alerta' }
  return { texto: `tope ${clp(tope)}`, tono: '' }
}
