import type { LineaND } from '../api/notas-debito'
import { leerPesos } from './numero-escrito'

/** Un renglón de la nota de débito tal como se escribe en la pantalla. */
export interface RenglonDeNotaDeDebito {
  descripcion: string
  /** El monto como se escribió: "15.000", "$ 15.000" o "15000". */
  monto: string
  tasaIva: '19' | '0'
}

/**
 * LOS PESOS DEL RENGLÓN, LEÍDOS COMO SE ESCRIBEN EN CHILE (S34, auditoría del
 * 12-11-2026). Antes se leían con `Number()`: "15.000" daba $15 y "1.500"
 * daba $2, y la nota salía al SII por eso. El punto son los miles, igual que en
 * el resto del sistema (`leerPesos`).
 */
export function pesosDelRenglon(renglon: RenglonDeNotaDeDebito): number {
  return leerPesos(renglon.monto) ?? 0
}

/** Los renglones que de verdad cobran algo: con qué se cobra y un monto mayor que cero. */
export function renglonesQueCobran(renglones: readonly RenglonDeNotaDeDebito[]): RenglonDeNotaDeDebito[] {
  return renglones.filter((r) => r.descripcion.trim() !== '' && pesosDelRenglon(r) > 0)
}

/** Lo que suma la nota, para mostrarlo antes de emitir. */
export function totalDeLosRenglones(renglones: readonly RenglonDeNotaDeDebito[]): number {
  return renglones.reduce((s, r) => s + pesosDelRenglon(r), 0)
}

/**
 * Las líneas que se le mandan al servidor. Cantidad 1 y el monto como precio:
 * un recargo no se cuenta en unidades, es un importe. Bruto porque es lo que el
 * cliente va a pagar.
 */
export function lineasDeLaNotaDeDebito(renglones: readonly RenglonDeNotaDeDebito[]): LineaND[] {
  return renglonesQueCobran(renglones).map((r) => ({
    descripcion: r.descripcion.trim(),
    cantidad: 1,
    precioUnitarioBruto: pesosDelRenglon(r),
    tasaIva: r.tasaIva,
  }))
}
