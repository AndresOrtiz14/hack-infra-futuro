/**
 * A QUIÉN SE LE DEVUELVE EL FOCO AL CERRAR UN MODAL.
 *
 * El foco de antes se guardaba en el efecto de abrir, y ese efecto corre DESPUÉS
 * del `autoFocus` del primer campo: lo que quedaba guardado era el campo del
 * propio modal. Al cerrar se le devolvía el foco a un campo que ya no existía y
 * el teclado quedaba en ninguna parte (en Vender, el escáner dejaba de escribir
 * en el buscador).
 *
 * Por eso el foco se guarda al renderizar la apertura (antes del `autoFocus`), y
 * al cerrar se devuelve solo si sigue en la página y no era del modal.
 */
export function focoParaDevolver<T extends { isConnected?: boolean }>(
  guardado: T | null,
  esDelModal: (el: T) => boolean,
): T | null {
  if (guardado === null) return null
  if (guardado.isConnected === false) return null
  if (esDelModal(guardado)) return null
  return guardado
}

/**
 * Qué foco guardar en este render: el que hay ahora si el modal RECIÉN se abre;
 * si ya estaba abierto (o sigue cerrado), el que ya estaba guardado.
 */
export function focoAGuardar<T>(abiertoAntes: boolean, abiertoAhora: boolean, activo: T | null, guardado: T | null): T | null {
  return abiertoAhora && !abiertoAntes ? activo : guardado
}
