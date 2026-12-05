import type { Cliente } from '../api/clientes'
import type { MovimientoCuentaCorriente } from '../api/fiado'
import { clp, fecha, fechaCompacta } from './format'

/**
 * LO QUE HACE FALTA PARA QUE EL FIADO REEMPLACE AL CUADERNO.
 *
 * El cuaderno dice quién pagó y a quién se le perdonó, se le muestra al
 * vecino y guarda la hoja del que ya saldó. Estas son las piezas que la
 * pantalla de Fiado necesita para hacer lo mismo.
 */

/**
 * La referencia del abono que no entró a la caja (ajuste, mercadería devuelta,
 * deuda perdonada). La pone el backend (`PREFIJO_REBAJA` en
 * cobrar-la-libreta.use-case.ts) y es lo único que la separa de un pago.
 */
const PREFIJO_REBAJA = 'rebaja:'
/** La del pago anotado en Fiado (`cobrar-la-libreta.use-case.ts`), entre o no a la caja. */
const PREFIJO_PAGO = 'fiado:'
/** Lo que el servidor le pega a la referencia del pago al anularlo. */
const SUFIJO_ANULACION = ':anulacion'

/**
 * ¿ES UN PAGO ANOTADO EN FIADO? Solo esos se anulan desde la cuenta del
 * cliente (auditoría del 03-11, U04). Un cobro en Vender se deshace anulando
 * la venta, y una devolución con su nota.
 */
export function esPagoDeFiado(m: Pick<MovimientoCuentaCorriente, 'tipo' | 'referenciaId'>): boolean {
  return (
    m.tipo === 'abono' &&
    (m.referenciaId.startsWith(PREFIJO_PAGO) || m.referenciaId.startsWith(PREFIJO_REBAJA)) &&
    !m.referenciaId.endsWith(SUFIJO_ANULACION)
  )
}

/**
 * ¿Es la línea que deja la anulación de un pago de Fiado? Una venta anulada
 * TAMBIÉN tiene origen 'anulacion': lo que las separa es la referencia, que
 * acá es la del pago con `:anulacion` al final.
 */
export function esAnulacionDePago(m: Pick<MovimientoCuentaCorriente, 'tipo' | 'origen' | 'referenciaId'>): boolean {
  if (m.tipo !== 'cargo' || m.origen !== 'anulacion' || !m.referenciaId.endsWith(SUFIJO_ANULACION)) return false
  const delPago = m.referenciaId.slice(0, -SUFIJO_ANULACION.length)
  return delPago.startsWith(PREFIJO_PAGO) || delPago.startsWith(PREFIJO_REBAJA)
}

/** Las referencias de los pagos que ya se anularon: se ven tachados y sin el botón. */
export function pagosAnulados(movimientos: readonly Pick<MovimientoCuentaCorriente, 'tipo' | 'origen' | 'referenciaId'>[]): Set<string> {
  return new Set(
    movimientos.filter(esAnulacionDePago).map((m) => m.referenciaId.slice(0, -SUFIJO_ANULACION.length)),
  )
}

/** ¿Este renglón lleva "Anular este pago"? Un pago de Fiado que todavía no se anuló. */
export function sePuedeAnularElPago(
  m: Pick<MovimientoCuentaCorriente, 'tipo' | 'referenciaId'>,
  anulados: ReadonlySet<string>,
): boolean {
  return esPagoDeFiado(m) && !anulados.has(m.referenciaId)
}

/** Lo que se confirma antes de anular, con el monto y el día a la vista. */
export function confirmacionDeAnulacion(m: Pick<MovimientoCuentaCorriente, 'monto' | 'fecha'>, hoy: Date = new Date()): string {
  return `Anular el pago de ${clp(m.monto)} del ${fechaCompacta(m.fecha, hoy)}. Vuelve a la deuda y, si entró a la caja, sale de la caja.`
}

/** Cómo se lee cada movimiento de la cuenta del cliente. */
export function lecturaDelMovimiento(m: Pick<MovimientoCuentaCorriente, 'tipo' | 'origen' | 'referenciaId'>): string {
  // Antes que el resto: con origen 'anulacion' se leía "Se anuló", como una venta.
  if (esAnulacionDePago(m)) return 'Pago anulado'
  if (m.origen === 'ajuste') {
    if (m.tipo === 'cargo') return 'Deuda de antes (del cuaderno)'
    // "No entró a la caja" y no "sin pago": el mismo camino se usa cuando el
    // cliente SÍ pagó y no había ninguna caja abierta (Fiado manda el abono sin
    // medio y el servidor lo anota como ajuste). Decirle "sin pago" en el
    // estado de cuenta que se le manda sería acusarlo de algo que no pasó.
    if (m.referenciaId.startsWith(PREFIJO_REBAJA)) return 'Bajado de la deuda (no entró a la caja)'
    return 'Pagó'
  }
  const lecturas: Record<string, string> = {
    venta: 'Se llevó mercadería',
    cobro: 'Pagó',
    nc: 'Devolución',
    nd: 'Cargo extra',
    anulacion: 'Se anuló',
  }
  return lecturas[m.origen] ?? m.origen
}

/**
 * A quién se le puede mirar la cuenta: todos los clientes con nombre, también
 * los que ya saldaron (su historial sigue ahí). El Consumidor final no es
 * nadie a quien cobrarle.
 */
export function clientesParaVerCuenta(clientes: Cliente[]): Cliente[] {
  return clientes
    .filter((c) => !c.esConsumidorFinal && c.activo)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
}

/** Lo que se le manda o se le imprime al cliente: su cuenta, en orden. */
export function estadoDeCuentaEnTexto(datos: {
  negocio: string
  cliente: string
  saldoDeudor: number
  movimientos: MovimientoCuentaCorriente[]
  hoy: string
}): string {
  const lineas = [...datos.movimientos]
    .sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime())
    .map((m) => `${fecha(m.fecha)}  ${lecturaDelMovimiento(m)}  ${m.tipo === 'cargo' ? '+' : '-'}${clp(m.monto)}`)
  const saldo =
    datos.saldoDeudor > 0
      ? `Debe: ${clp(datos.saldoDeudor)}`
      : datos.saldoDeudor < 0
        ? `Tiene a favor: ${clp(-datos.saldoDeudor)}`
        : 'Está al día: no debe nada'
  return [
    datos.negocio.trim() === '' ? 'Estado de cuenta' : `${datos.negocio.trim()}: estado de cuenta`,
    `Cliente: ${datos.cliente}`,
    `Al ${datos.hoy}`,
    '',
    ...(lineas.length === 0 ? ['Sin movimientos.'] : lineas),
    '',
    saldo,
  ].join('\n')
}

/**
 * El enlace para mandarlo por WhatsApp. Con el teléfono del cliente abre su
 * conversación; sin él, WhatsApp pregunta a quién. Un celular chileno de 9
 * dígitos se completa con el 56.
 */
export function enlaceDeWhatsapp(telefono: string | null | undefined, texto: string): string {
  const digitos = (telefono ?? '').replace(/\D/g, '')
  const numero = digitos.length === 9 ? `56${digitos}` : digitos.length === 11 && digitos.startsWith('56') ? digitos : ''
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`
}
