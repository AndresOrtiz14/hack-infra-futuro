import { CodigoMedioPago } from '../../domain/value-objects/medio-pago.vo';
import { CobroDeLaVenta, DevolucionDeLaVenta } from '../ports/venta-devuelta.port';

const DE_TARJETA: readonly CodigoMedioPago[] = ['debito', 'credito'];

const suma = (filas: ReadonlyArray<{ monto: number }>): number => filas.reduce((s, f) => s + f.monto, 0);
const conTarjeta = (fila: { medio: CodigoMedioPago | null }): boolean =>
  fila.medio !== null && DE_TARJETA.includes(fila.medio);

/**
 * CUÁNTO DE UNA DEVOLUCIÓN SALE EN PLATA (P8, auditoría del 12-11-2026).
 *
 * Se devuelve en plata solo lo que entró por esa venta. Antes salía el total
 * de la nota aunque la venta fuera fiada o nunca se hubiera cobrado: el cajón
 * quedaba en negativo y el cliente seguía debiendo lo que se le devolvió.
 *
 * - `efectivo`: hasta lo cobrado de la venta, por cualquier medio, menos lo que
 *   ya se le devolvió en plata (otra nota, la anulación). Que una venta con
 *   débito se devuelva en billetes sigue valiendo (A8): esa plata sí entró.
 * - `tarjeta`: lo mismo, y además hasta lo cobrado con tarjeta menos lo ya
 *   devuelto a la tarjeta: a la máquina no se le anula más de lo que pasó por ella.
 *
 * El resto no es plata que haya entrado: quien llama lo deja en la cuenta del
 * cliente, donde rebaja la deuda y, si sobra, queda a favor.
 */
export function plataQueSePuedeDevolver(
  forma: 'efectivo' | 'tarjeta',
  monto: number,
  cobros: readonly CobroDeLaVenta[],
  devoluciones: readonly DevolucionDeLaVenta[],
): number {
  let disponible = suma(cobros) - suma(devoluciones);
  if (forma === 'tarjeta') {
    disponible = Math.min(disponible, suma(cobros.filter(conTarjeta)) - suma(devoluciones.filter(conTarjeta)));
  }
  return Math.max(0, Math.min(monto, disponible));
}
