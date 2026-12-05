/**
 * PEDIRLE FOLIOS AL SII DESDE LA PANTALLA.
 *
 * El servidor hace el recorrido por el sitio del SII con el certificado del
 * negocio y deja cargado el archivo que el SII entrega (`POST /fiscal/cafs`).
 * Acá vive lo que se decide antes de apretar: cuántos, y qué se le dice a la
 * persona antes de pedirlos.
 *
 * PEDIR FOLIOS NO SE DESHACE. El SII asigna el rango al confirmar, y ese rango
 * queda usado aunque el negocio nunca lo ocupe. Por eso hay un aviso antes, y
 * por eso la cantidad se lee con cuidado: un cero de más es un rango que no se
 * devuelve.
 */

export type LecturaDeCantidad = { cantidad: number; error: null } | { cantidad: null; error: string }

/** Lo que escribió la persona, como cantidad de folios. Acepta "1.000", que es como se escribe acá. */
export function leerCantidadDeFolios(texto: string): LecturaDeCantidad {
  const limpio = texto.trim().replace(/\./g, '')
  if (limpio === '') return { cantidad: null, error: 'Escribe cuántos folios necesitas' }
  if (!/^\d+$/.test(limpio)) return { cantidad: null, error: 'La cantidad va en números enteros, sin decimales' }
  const cantidad = Number(limpio)
  if (cantidad < 1) return { cantidad: null, error: 'Pide al menos un folio' }
  return { cantidad, error: null }
}

/** "1 folio", "1.000 folios". */
export function cuantosFolios(cantidad: number): string {
  return cantidad === 1 ? '1 folio' : `${cantidad.toLocaleString('es-CL')} folios`
}

/** El aviso antes de pedir: cuántos, de qué documento, para quién, y que no hay vuelta atrás. */
export function avisoAntesDePedir(pedido: { cantidad: number; nombreDelTipo: string; rut?: string | null }): string {
  const paraQuien = pedido.rut ? ` para el RUT ${pedido.rut}` : ''
  return (
    `Vas a pedirle al SII ${cuantosFolios(pedido.cantidad)} de ${pedido.nombreDelTipo.toLowerCase()}${paraQuien}. ` +
    'Una vez que el SII los entrega, no se pueden devolver.'
  )
}
