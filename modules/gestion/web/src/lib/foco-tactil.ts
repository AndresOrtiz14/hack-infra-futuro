/**
 * Cuándo conviene poner el cursor en un campo, según haya teclado físico o no.
 *
 * En una tablet o un celular, poner el cursor en un campo ABRE EL TECLADO de la
 * pantalla: tapa el botón de Cobrar y, si la lista de productos estaba abajo,
 * la lleva de vuelta al principio. Con teclado físico (o pistola) pasa al revés:
 * el cursor tiene que volver al buscador para que la siguiente lectura entre.
 */

/** Hay teclado físico si el puntero no es un dedo. Sin matchMedia (pruebas), se asume que sí. */
export function hayTecladoFisico(matchMedia?: (q: string) => { matches: boolean }): boolean {
  if (!matchMedia) return true
  return !matchMedia('(pointer: coarse)').matches
}

/**
 * Después de agregar un producto a la cuenta, ¿el cursor vuelve al buscador?
 *
 * Con teclado físico, siempre. En pantalla táctil, solo si se estaba buscando
 * (había algo escrito o escaneado): ahí el teclado ya estaba abierto y se sigue
 * escribiendo. Si se tocó un azulejo con el buscador vacío, no se abre nada.
 */
export function enfocarBuscadorTrasAgregar(opts: { conTeclado: boolean; buscando: string }): boolean {
  return opts.conTeclado || opts.buscando.trim() !== ''
}

/**
 * Al abrir una ventana con un formulario, ¿el cursor va al primer campo?
 *
 * Con teclado, sí: se escribe de una. En pantalla táctil, no: el teclado se
 * abría en el Nombre y el precio que se escribía se pegaba al nombre. Ahí la
 * persona toca el campo que quiere cambiar.
 */
export function enfocarPrimerCampoAlAbrir(conTeclado: boolean): boolean {
  return conTeclado
}
