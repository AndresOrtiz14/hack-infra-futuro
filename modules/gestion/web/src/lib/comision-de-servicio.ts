import type { TipoComision } from '../api/servicios'
import { leerCantidad } from './numero-escrito'

/**
 * LA COMISIÓN DE UNA RECARGA, COMO SE ESCRIBIÓ (A5, auditoría del 12-11).
 *
 * Los campos ya leen el número a la chilena y entregan algo que `Number()`
 * entiende: "2,5" sale del campo del porcentaje como "2.5", y "1.000" del de
 * pesos como "1000". La pantalla después le sacaba los puntos como si fueran
 * de miles, y la comisión de 2,5 % se guardaba como 25 %: el negocio anotaba
 * diez veces lo que de verdad ganaba y le rendía de menos a la compañía.
 *
 * Acá se lee con el mismo lector de los campos, sin sacarle nada. Los pesos van
 * enteros. `null` si no hay número: no se guarda un cero por un campo vacío.
 */
export function comisionParaGuardar(tipo: TipoComision, valor: string): number | null {
  const n = leerCantidad(valor)
  if (n === null) return null
  return tipo === 'fijo' ? Math.round(n) : n
}
