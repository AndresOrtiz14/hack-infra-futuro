/**
 * LO QUE SALIÓ DEL CAJÓN, EXPLICADO. El papel del cierre decía "Salió en
 * efectivo $11.500" y listaba solo el gasfíter de $1.500: lo levantado al
 * banco o a la caja fuerte, lo pagado con la caja y lo devuelto en efectivo
 * no sale entre los retiros. La diferencia se muestra en su propia línea.
 */
export function otrasSalidasDelTurno(salioEnEfectivo: number, retirosTotal: number): number {
  return Math.max(0, salioEnEfectivo - retirosTotal)
}

/**
 * CUÁNTO LEVANTAR AL CERRAR, con fondo fijo: lo contado menos el fondo que se
 * deja para dar vuelto mañana. Sin fondo fijo, o si no sobra nada, nada.
 */
export function levantarAlCerrar(contado: number | null, fondoFijo: number | null): number {
  if (contado === null || fondoFijo === null) return 0
  return Math.max(0, contado - fondoFijo)
}
