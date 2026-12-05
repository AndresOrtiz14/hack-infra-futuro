/**
 * ¿EL SERVIDOR PIDE LA CLAVE PARA ESTA PROMO? (#29 de la lista del 29-11). Una
 * promoción que rebaja más de la mitad del precio pide la clave de un
 * administrador al guardarla y al volver a prenderla. Devuelve lo que dice el
 * servidor (cuánto rebaja), para mostrarlo en la ventana de la clave; `null`
 * si el error es otro. Un servidor anterior nunca la pide.
 */
export function pideLaClaveDeLaPromo(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null
  const { codigo, message } = error as { codigo?: unknown; message?: unknown }
  return codigo === 'PROMOCION_PIDE_CLAVE' && typeof message === 'string' ? message : null
}
