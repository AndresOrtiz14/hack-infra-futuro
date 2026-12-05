import { fechaLocal } from './format'

/**
 * EL ABONO DE LA TARJETA: qué días cubre y cuánto se llevó de comisión. En
 * pantalla se dice "depósito del banco": "abono" es lo que deja el cliente en
 * un encargo.
 *
 * Antes venía marcado "Sé qué días cubre" con hoy a hoy: el abono que llega
 * hoy es de lo vendido ayer (o el viernes), así que la comisión salía contra
 * lo vendido hoy y se grababa como gasto una comisión inventada. Ahora el
 * período no viene marcado, y al marcarlo propone el día hábil anterior al
 * abono, que es lo que Transbank suele depositar.
 */

function aTexto(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** El día hábil anterior a la fecha del abono ("2026-09-14", lunes, da el viernes "2026-09-11"). */
export function diaHabilAnterior(fecha: string): string {
  const d = fechaLocal(fecha)
  do {
    d.setDate(d.getDate() - 1)
  } while (d.getDay() === 0 || d.getDay() === 6)
  return aTexto(d)
}

/** La comisión como porcentaje de lo vendido, con coma: "11,1%". Sin ventas, nada. */
export function porcentajeDeComision(comision: number, vendido: number): string | null {
  if (vendido <= 0) return null
  return porcentajeConComa(Math.round((comision / vendido) * 1000) / 10)
}

/** Un porcentaje como se escribe en Chile: 11,1% y no 11.1%. */
export function porcentajeConComa(pct: number): string {
  return `${pct.toLocaleString('es-CL', { maximumFractionDigits: 1 })}%`
}
