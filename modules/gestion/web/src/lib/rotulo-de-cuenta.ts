import { clp } from './format'

/**
 * CÓMO SE NOMBRA UNA CUENTA EN UN SELECTOR DE "DE DÓNDE SALE LA PLATA".
 *
 * Con el saldo al lado cuando la persona puede verlo, y el nombre pelado
 * cuando no. El servidor ya no le manda el saldo al que entra a la lista solo
 * por Gastos (nombrar la cuenta no es mirar cuánta plata hay adentro), y el
 * pago de una compra lo armaba igual con `clp(c.saldo)`: le salía "Caja ($NaN)",
 * o peor, con un servidor viejo le mostraba el saldo del banco.
 *
 * Se decide por lo que LLEGÓ, no por el permiso: si el saldo no vino, no hay
 * nada que mostrar, y si vino es porque el servidor ya decidió que lo puede ver.
 */
export function rotuloDeCuenta(cuenta: { nombre: string; saldo?: number | null }): string {
  return typeof cuenta.saldo === 'number' && Number.isFinite(cuenta.saldo)
    ? `${cuenta.nombre} (${clp(cuenta.saldo)})`
    : cuenta.nombre
}
