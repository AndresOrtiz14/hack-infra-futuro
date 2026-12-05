import { conceptoDelMovimiento } from '../../lib/caja-simple'
import { hora } from '../../lib/format'

/**
 * LA PANTALLA CAJA DE LA CAJA INSTALADA: la cuenta del cajón y lo vendido en
 * el turno, armados acá para poder probarlos.
 */

/** Lo que se lee de un movimiento del kardex del cajón. */
export interface MovimientoDelCajon {
  id: string
  /** `null` cuando el servidor lo esconde (cuenta a ciegas): las ventas, no lo anotado a mano. */
  delta: number | null
  concepto: string
  fecha: string
  medioPago: string | null
}

/**
 * ¿LO ANOTÓ UNA PERSONA? Sacar o poner plata, un gasto pagado con el cajón,
 * llevarla a otra cuenta. Esos van uno por uno en la cuenta del cajón, con su
 * hora y su motivo; lo demás (las ventas, sus anulaciones, el redondeo, las
 * devoluciones) va junto en "Ventas en efectivo".
 *
 * El ajuste al abrir NO va: ya está adentro de lo que se contó al abrir.
 */
export function esMovimientoAMano(concepto: string): boolean {
  if (/^Ajuste al abrir/i.test(concepto)) return false
  return (
    /^(Retiro|Retiro anulado|Puse plata|Puso plata|Sacó plata|Anulado|Gasto |Anulación gasto|Pago compra|Abono compra)/.test(concepto) ||
    // Llevar plata a otra cuenta o traerla: el servidor lo graba "motivo → destino".
    / [→←] /.test(concepto)
  )
}

export interface RenglonDelCajon {
  id: string
  signo: '+' | '-'
  titulo: string
  detalle: string
  monto: number
}

/**
 * LA CUENTA DEL CAJÓN: con cuánto se abrió, más lo que entró en efectivo,
 * menos lo que se sacó, igual a lo que debería haber.
 *
 * "Ventas en efectivo" sale por diferencia contra lo que el servidor dice que
 * debería haber (`enCajon`), que es el único dueño de esa cuenta: así la suma
 * de la pantalla siempre da el número de abajo, aunque en el turno haya
 * redondeos, devoluciones o un fiado que se pagó en efectivo.
 *
 * A ciegas (`enCajon` en null) no hay ni ventas ni total: solo lo que se anotó
 * a mano, que el servidor sí manda.
 */
export function cuentaDelCajon(input: {
  saldoInicial: number
  enCajon: number | null
  movimientos: readonly MovimientoDelCajon[]
  desde: string
}): { alAbrir: number; ventasEnEfectivo: number | null; aMano: RenglonDelCajon[]; debeHaber: number | null } {
  const desde = new Date(input.desde).getTime()
  const aMano = input.movimientos
    .filter((m) => m.delta !== null && m.delta !== 0 && new Date(m.fecha).getTime() >= desde && esMovimientoAMano(m.concepto))
    .sort((a, b) => (a.fecha < b.fecha ? -1 : 1))
    .map((m) => {
      const delta = m.delta as number
      return {
        id: m.id,
        signo: delta < 0 ? ('-' as const) : ('+' as const),
        titulo: delta < 0 ? 'Sacaste' : 'Pusiste',
        detalle: `${hora(m.fecha)} · ${motivoDe(m)}`,
        monto: Math.abs(delta),
      }
    })
  if (input.enCajon === null) return { alAbrir: input.saldoInicial, ventasEnEfectivo: null, aMano, debeHaber: null }
  const neto = aMano.reduce((s, r) => s + (r.signo === '-' ? -r.monto : r.monto), 0)
  return {
    alAbrir: input.saldoInicial,
    ventasEnEfectivo: input.enCajon - input.saldoInicial - neto,
    aMano,
    debeHaber: input.enCajon,
  }
}

/** El motivo en palabras, sin repetir "Sacó plata" que ya dice el título. */
function motivoDe(m: MovimientoDelCajon): string {
  const dicho = conceptoDelMovimiento(m)
  return dicho.replace(/^(Sacó plata|Puso plata): /, '')
}

export interface VendidoPorMedio {
  medio: string
  nombre: string
  monto: number
  /** De 0 a 100, contra el medio que más vendió: el largo de la barra. */
  largo: number
}

const ORDEN: Array<[string, string]> = [
  ['efectivo', 'Efectivo'],
  ['debito', 'Débito'],
  ['credito', 'Crédito'],
  ['transferencia', 'Transferencia'],
  ['cheque', 'Cheque'],
  ['fiado', 'Fiado'],
]

/**
 * LO VENDIDO EN EL TURNO, POR MEDIO, con el largo de cada barra. Efectivo,
 * débito y crédito van siempre (en $0 también dicen algo: "hoy nadie pagó
 * con crédito"); el cheque y el fiado solo si hubo.
 */
export function vendidoPorMedio(porMedio: ReadonlyArray<{ medio: string; monto: number | null }>): VendidoPorMedio[] {
  const montoDe = (medio: string) => porMedio.filter((m) => m.medio === medio).reduce((s, m) => s + (m.monto ?? 0), 0)
  const filas = ORDEN.map(([medio, nombre]) => ({ medio, nombre, monto: montoDe(medio) })).filter(
    (f) => ['efectivo', 'debito', 'credito', 'transferencia'].includes(f.medio) || f.monto > 0,
  )
  const mayor = Math.max(0, ...filas.map((f) => f.monto))
  return filas.map((f) => ({ ...f, largo: mayor > 0 ? Math.round((f.monto / mayor) * 100) : 0 }))
}
