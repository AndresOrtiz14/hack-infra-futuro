/**
 * LA BARRA DE LA CUENTA EN CELULAR.
 *
 * En el teléfono la cuenta queda debajo de todo el catálogo: para ver qué se
 * está cobrando había que bajar producto por producto con el cliente esperando.
 * Mientras la cuenta no se ve, una barra fija abajo dice cuántos productos van
 * y el total, y un toque lleva a la cuenta.
 *
 * Devuelve lo que dice la barra, o `null` si no tiene que aparecer: con la
 * cuenta vacía no hay nada que cobrar, y con la cuenta a la vista taparía el
 * botón Cobrar, que es justo lo que se quiere tocar.
 */
export function barraDeLaCuenta(renglones: number, cobrarALaVista: boolean): string | null {
  if (renglones <= 0 || cobrarALaVista) return null
  return `${renglones} ${renglones === 1 ? 'producto' : 'productos'}`
}

/**
 * LO QUE TIENE QUE VERSE ES EL BOTÓN COBRAR ENTERO, no el borde de la cuenta
 * (auditoría del 03-11-2026). La barra se iba apenas asomaban 40 px de la
 * cuenta: con dos productos tocados, abajo solo se veía el título "Cuenta"
 * tapado por el total, y Cobrar quedaba 160 px bajo el borde. El que toca
 * desde el teléfono no sabía si el toque había entrado, y tocaba dos veces.
 */
export const COBRAR_SE_VE_ENTERO = 0.99

export function cobrarALaVista(entrada: { intersectionRatio: number }): boolean {
  return entrada.intersectionRatio >= COBRAR_SE_VE_ENTERO
}
