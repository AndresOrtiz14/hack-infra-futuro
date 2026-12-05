/**
 * "TODOS LOS LOCALES" TIENE QUE DECIR QUE ES DE TODOS.
 *
 * En esa vista el Stock mostraba el mismo producto una vez por local, sin decir
 * de cuál era, y un pago de fiado fallaba con "Configura a qué cuenta va el
 * efectivo en Caja → Cuentas", que manda a una pantalla que el negocio no tiene:
 * lo que faltaba era elegir un local.
 */

/** El subtítulo de Stock: en un local, lo de ese local; en el consolidado, la suma. */
export function subtituloDelStock(consolidado: boolean): string {
  return consolidado
    ? 'Sumado de todos tus locales, y cuánta plata hay parada ahí. Elige un local arriba para ver el suyo.'
    : 'Lo que tienes en el local, y cuánta plata hay parada ahí.'
}

/**
 * EL ERROR DE UN PAGO, DICIENDO QUÉ HACER. El servidor no sabe que quien cobra
 * está mirando todos los locales juntos; la pantalla sí.
 */
export function mensajeDeErrorDePago(mensaje: string, consolidado: boolean): string {
  if (consolidado && /Caja → Cuentas|cuenta va/i.test(mensaje)) {
    return 'Estás viendo todos los locales juntos: elige arriba el local donde recibiste la plata y registra el pago de nuevo. La plata entra a la caja de un local.'
  }
  return mensaje
}

/**
 * ¿El pago entra a la caja? Arranca apagado en el consolidado: no hay una caja
 * a la que entrar hasta elegir un local, y con él encendido el pago fallaba
 * entero en vez de bajar la deuda.
 */
export function elPagoEntraACajaAlEmpezar(consolidado: boolean): boolean {
  return !consolidado
}
