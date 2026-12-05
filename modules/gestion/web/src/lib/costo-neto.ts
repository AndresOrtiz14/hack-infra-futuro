import { IVA } from './precios'
import { DECIMAS_DE_TASA_ILA, type CodigoIla } from './impuesto-a-las-bebidas'

/**
 * EL COSTO SE GUARDA NETO, SIN IVA.
 *
 * Auditoría del 19-10: el campo decía "Costo ($)" a secas, y la mitad de los
 * comerciantes escribía lo que dice la factura al pie, con IVA. Ese 19 % es
 * crédito fiscal, no costo: el producto parecía dejar menos de lo que deja. El
 * campo ahora dice "neto" y deja escribirlo con IVA; acá se hace la cuenta.
 *
 * CON EL IMPUESTO A LAS BEBIDAS (re-auditoría del 19-10). En una bebida, lo que
 * dice la factura por unidad es neto + IVA + ILA, y los dos impuestos salen del
 * MISMO neto (el IVA no se cobra sobre el ILA). Dividir eso por 1,19 dejaba un
 * ILA metido como si fuera neto y con IVA encima: la cerveza al 20,5 % quedaba
 * con su costo bajo. El costo que se guarda es el neto más el ILA, porque el
 * ILA no se recupera y es parte de lo que costó (igual que en la compra).
 */
export function netoDesdeConIva(conIva: number, codigoIla?: CodigoIla | null): number {
  const decimasIla = codigoIla ? DECIMAS_DE_TASA_ILA[codigoIla] : 0
  // En milésimas para que la cuenta sea con enteros: neto = T / (1 + IVA + ILA)
  // y el costo es neto × (1 + ILA).
  const milesimasIva = Math.round(IVA * 1000)
  return Math.round((conIva * (1000 + decimasIla)) / (1000 + milesimasIva + decimasIla))
}

/** Lo que se guarda, según cómo se escribió. `''` sigue siendo "sin costo". */
export function costoParaGuardar(escrito: string, conIva: boolean, codigoIla?: CodigoIla | null): string {
  if (escrito.trim() === '') return ''
  const n = Number(escrito)
  if (!Number.isFinite(n)) return escrito
  return conIva ? String(netoDesdeConIva(n, codigoIla)) : escrito
}
