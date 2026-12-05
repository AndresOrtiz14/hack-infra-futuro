/**
 * LO QUE YA QUEDÓ GRABADO CON LAS PALABRAS VIEJAS.
 *
 * Desde el 18-10 el servidor graba los movimientos con el vocabulario nuevo
 * ("Depósito del banco", "Abono de encargo"), pero lo grabado antes queda como
 * se escribió ese día: es historia y no se reescribe en la base. Acá se lee
 * con las palabras de hoy, para que el mismo movimiento no se llame de dos
 * maneras en la misma lista.
 */
const REEMPLAZOS: [RegExp, string][] = [
  [/^Reversa abono Transbank\b/, 'Reversa del depósito del banco'],
  [/^Abono Transbank\b/, 'Depósito del banco'],
  [/^Comisión Transbank\b/, 'Comisión de la máquina de tarjetas'],
  [/^Levantada de caja$/, 'Sacada a otra cuenta'],
  [/^Seña de encargo\b/, 'Abono de encargo'],
  [/^Seña ya cobrada del encargo\b/, 'Abono ya cobrado del encargo'],
]

export function conPalabrasNuevas(texto: string): string {
  for (const [viejo, nuevo] of REEMPLAZOS) {
    if (viejo.test(texto)) return texto.replace(viejo, nuevo)
  }
  return texto
}
