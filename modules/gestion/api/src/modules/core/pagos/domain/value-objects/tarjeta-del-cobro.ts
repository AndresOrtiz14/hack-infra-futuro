import { ClaveMedioPagoPos } from './medio-pago-pos.vo';

/**
 * EL MEDIO QUE INFORMA LA MÁQUINA, que es más ancho que el que se le puede
 * pedir (`ClaveMedioPagoPos`, solo crédito o débito).
 *
 * La Point de Mercado Pago SIEMPRE le ofrece al cliente elegir entre tarjeta y
 * efectivo, y no hay forma de impedirlo por API: si eligió efectivo, la máquina
 * informa el pago en efectivo y esa plata quedó en el cajón. Registrarla como
 * tarjeta descuadra el cierre de caja por los dos lados a la vez (faltante en
 * efectivo, sobrante en tarjetas), y eso ya pasó con una Point real el
 * 30-09-2026: $2.000 en efectivo anotados como débito.
 */
export type MedioInformadoPorLaMaquina = ClaveMedioPagoPos | 'efectivo';

/**
 * Con qué pagó el cliente, según lo informa la máquina al aprobar.
 *
 * Cada dato puede faltar: no todos los proveedores entregan todo, y lo que no
 * llega no se inventa. `tipo` es el medio REAL (en Mercado Pago lo elige el
 * cliente en la máquina, no el cajero): es el que tiene que ir a la caja. Con
 * `tipo: 'efectivo'` no hubo tarjeta y `marca` y `ultimos4` van en `null`.
 */
export interface TarjetaDelCobro {
  /** "Visa", "Mastercard", "Redcompra"... */
  marca: string | null;
  /** Los cuatro últimos números, tal como van impresos en el voucher. */
  ultimos4: string | null;
  tipo: MedioInformadoPorLaMaquina | null;
}

/** La tarjeta, o `null` si el proveedor no informó ningún dato de ella. */
export function tarjetaSiHayDatos(tarjeta: TarjetaDelCobro | null | undefined): TarjetaDelCobro | null {
  if (tarjeta === null || tarjeta === undefined) {
    return null;
  }
  if (tarjeta.marca === null && tarjeta.ultimos4 === null && tarjeta.tipo === null) {
    return null;
  }
  return { marca: tarjeta.marca, ultimos4: tarjeta.ultimos4, tipo: tarjeta.tipo };
}
