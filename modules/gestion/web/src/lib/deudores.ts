import { clp, fechaCompacta } from './format'

/**
 * DESDE CUÁNDO DEBE Y CUÁNDO PAGÓ, en una línea.
 *
 * Con solo el saldo, el que debe $8.000 desde hace tres meses se veía igual que
 * el que fió ayer, y la conversación de cobranza se tenía a ciegas. El servidor
 * dice desde cuándo (el fiado más viejo que todavía no está pagado) y el último
 * pago de verdad; acá se dice en palabras. Un servidor anterior no lo manda y
 * la línea no sale.
 */
export function antiguedadDeLaDeuda(
  d: { saldoDeudor: number; debeDesde?: string | null; ultimoPago?: { fecha: string; monto: number } | null },
  hoy: Date = new Date(),
): string | null {
  const partes: string[] = []
  if (d.saldoDeudor > 0 && d.debeDesde) {
    // Por días del calendario y no por tramos de 24 horas: lo de ayer en la tarde es "hace 1 día".
    const desde = new Date(d.debeDesde)
    const diaDe = (f: Date) => new Date(f.getFullYear(), f.getMonth(), f.getDate()).getTime()
    const dias = Math.round((diaDe(hoy) - diaDe(desde)) / (24 * 60 * 60 * 1000))
    const hace = dias <= 0 ? 'hoy' : dias === 1 ? 'hace 1 día' : `hace ${dias} días`
    partes.push(`Debe desde el ${fechaCompacta(d.debeDesde, hoy)} (${hace})`)
  }
  if (d.ultimoPago === null && d.saldoDeudor > 0 && d.debeDesde) partes.push('nunca ha pagado')
  if (d.ultimoPago) partes.push(`último pago ${clp(d.ultimoPago.monto)} el ${fechaCompacta(d.ultimoPago.fecha, hoy)}`)
  return partes.length === 0 ? null : partes.join(' · ')
}

/** Sin tildes ni mayúsculas: "jose" encuentra a "José". */
function normal(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

/** Los deudores cuyo nombre contiene lo buscado (todos, si no se busca nada). */
export function buscarDeudores<T extends { clienteId: string }>(
  lista: readonly T[],
  texto: string,
  nombreDe: (clienteId: string) => string,
): T[] {
  const buscado = normal(texto)
  if (buscado === '') return [...lista]
  return lista.filter((d) => normal(nombreDe(d.clienteId)).includes(buscado))
}

type ConFechas = {
  saldoDeudor: number
  debeDesde?: string | null
  ultimoPago?: { fecha: string; monto: number } | null
  diasSinPagar?: number | null
}

/**
 * CUÁNTOS DÍAS LLEVA SIN PAGAR (24-10-2026). El dueño no quiere plazos ni
 * "vencido": quiere saber los días. Los manda el servidor; con uno de antes se
 * sacan de lo que ya mandaba (el último pago, o desde cuándo debe, el más nuevo
 * de los dos). `null` si no debe.
 */
export function diasSinPagar(d: ConFechas, hoy: Date = new Date()): number | null {
  if (d.saldoDeudor <= 0) return null
  if (d.diasSinPagar !== undefined) return d.diasSinPagar
  const fechas = [d.debeDesde, d.ultimoPago?.fecha].filter((f): f is string => typeof f === 'string')
  if (fechas.length === 0) return null
  const desde = new Date(Math.max(...fechas.map((f) => new Date(f).getTime())))
  const diaDe = (f: Date) => new Date(f.getFullYear(), f.getMonth(), f.getDate()).getTime()
  return Math.max(0, Math.round((diaDe(hoy) - diaDe(desde)) / (24 * 60 * 60 * 1000)))
}

/** "Lleva 12 días sin pagar", en palabras. `null` si no debe o no se sabe. */
export function diasSinPagarEnPalabras(d: ConFechas, hoy: Date = new Date()): string | null {
  const dias = diasSinPagar(d, hoy)
  if (dias === null) return null
  if (dias === 0) return 'Pagó o se le fió hoy'
  return dias === 1 ? 'Lleva 1 día sin pagar' : `Lleva ${dias} días sin pagar`
}

export type OrdenDeDeudores = 'monto' | 'dias'

/**
 * Los que deben primero (por lo que deben, o por los días que llevan sin pagar,
 * los de más días arriba) y los que tienen saldo a favor al final.
 */
export function ordenarDeudores<T extends ConFechas>(lista: readonly T[], orden: OrdenDeDeudores, hoy: Date = new Date()): T[] {
  const deben = lista.filter((d) => d.saldoDeudor > 0)
  const aFavor = lista.filter((d) => d.saldoDeudor < 0)
  if (orden === 'dias') {
    deben.sort((a, b) => (diasSinPagar(b, hoy) ?? -1) - (diasSinPagar(a, hoy) ?? -1) || b.saldoDeudor - a.saldoDeudor)
  } else {
    deben.sort((a, b) => b.saldoDeudor - a.saldoDeudor)
  }
  return [...deben, ...aFavor]
}

/**
 * LA LISTA NO SE DIBUJA SIN LOS NOMBRES (auditoría del 03-11, D03).
 *
 * Las deudas llegaban antes que los clientes y cada fila decía "Cliente", con
 * su monto y sus botones ya activos: con alguien esperando para pagar, el que
 * atendía tocaba "Anotar pago" en la fila que creía de la vecina y el abono
 * quedaba en otra cuenta. Hasta tener las dos cosas va el esqueleto; si los
 * nombres no llegan, se dice, en vez de mostrar filas que no se pueden leer.
 */
export type VistaDeFiado = { que: 'esqueleto' } | { que: 'error'; mensaje: string } | { que: 'lista' }

interface Pedido {
  hay: boolean
  error: string | null
}

export function queMostrarEnFiado(deudas: Pedido, clientes: Pedido): VistaDeFiado {
  if (deudas.hay && clientes.hay) return { que: 'lista' }
  if (deudas.error !== null) return { que: 'error', mensaje: deudas.error }
  if (clientes.error !== null) {
    return {
      que: 'error',
      mensaje: `No pudimos traer los nombres de tus clientes, así que no te mostramos la lista para no confundir una cuenta con otra. ${clientes.error}`,
    }
  }
  return { que: 'esqueleto' }
}

/**
 * Lo que dice la fila de alguien que no está en la lista de clientes (borrado,
 * o de otro lado). Nunca "Cliente", que se lee como un nombre.
 */
export const SIN_NOMBRE = 'Sin nombre en Clientes'

export function nombreDelDeudor(nombres: ReadonlyMap<string, string>, clienteId: string): string {
  return nombres.get(clienteId) ?? SIN_NOMBRE
}
