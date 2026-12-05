/**
 * EL NÚMERO DE UNA NOTA, COMO EL DE LA BOLETA QUE CORRIGE.
 *
 * La lista decía "1" al lado de "Boleta N° 19": dos números, uno con prefijo y
 * otro sin. La nota que todavía no se emite no tiene número.
 */
export function numeroDeNota(correlativo: number | null | undefined): string {
  return correlativo == null ? 'sin emitir' : `N° ${correlativo}`
}
