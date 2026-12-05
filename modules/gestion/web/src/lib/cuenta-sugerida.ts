import type { Cuenta, DestinoPorMedio } from '../api/caja'

/**
 * QUÉ CUENTA SE PROPONE CUANDO LA PLATA ENTRA O SALE.
 *
 * Pagar una factura, registrar una recarga y levantar plata del cajón
 * proponían la primera cuenta que llegaba del servidor, y esa lista venía sin
 * orden: a veces Banco, a veces "Transbank por cobrar". Quien no miraba el
 * selector dejaba la plata en la cuenta equivocada, el cierre no cuadraba y
 * una recarga en efectivo terminó en el Banco.
 *
 * Ahora la cuenta se propone por lo que se está haciendo:
 *
 *   1. La cuenta que el negocio configuró para ese medio (Caja, "A qué cuenta
 *      va cada medio"): el efectivo a la Caja, la transferencia al Banco.
 *   2. Si no hay nada configurado, la cuenta del tipo que corresponde.
 *   3. Si tampoco, la principal.
 *   4. Y recién ahí la primera, pero en un orden fijo, nunca la que llegó.
 */

/** Lo que se hace con la plata: cobrar algo o pagar algo. */
export type SentidoDeLaPlata = 'entra' | 'sale'

const ES_TARJETA = new Set(['tarjeta', 'debito', 'credito'])

/**
 * Principal primero, después por nombre. El mismo orden que usa el servidor,
 * repetido acá para que la pantalla no dependa de que el servidor ya lo tenga.
 */
export function ordenarCuentas(cuentas: Cuenta[]): Cuenta[] {
  return [...cuentas].sort(
    (a, b) =>
      Number(b.esPrincipal) - Number(a.esPrincipal) ||
      a.nombre.localeCompare(b.nombre, 'es') ||
      a.id.localeCompare(b.id),
  )
}

/**
 * DE DÓNDE SE PUEDE PAGAR: LA CAJA Y EL BANCO, NADA MÁS.
 *
 * "Máquina de tarjetas por cobrar" y "Mercado Pago por cobrar" son plata que
 * el negocio todavía no recibe: lo que la máquina o Mercado Pago le van a
 * depositar por sus ventas. Aparecían en "Sale de" al anotar un gasto o pagar
 * una factura, y elegirlas por error dejaba lo pendiente con la máquina
 * descuadrado contra el depósito. Si el negocio no tuviera ni caja ni banco
 * activos, se muestran todas para no dejar la ventana sin cuenta.
 */
export function cuentasParaPagar(cuentas: Cuenta[]): Cuenta[] {
  const conPlata = cuentas.filter((c) => c.tipo === 'caja' || c.tipo === 'banco')
  return conPlata.length > 0 ? conPlata : cuentas
}

/**
 * El medio en el vocabulario de la configuración de la caja.
 *
 * Compras habla de "tarjeta" y la caja de débito y crédito. Y lo que se PAGA
 * con tarjeta sale del banco: "Transbank por cobrar" es la plata que Transbank
 * le debe al negocio por sus ventas, no una cuenta desde la que se paga.
 */
function medioConfigurado(medio: string, sentido: SentidoDeLaPlata): string {
  if (!ES_TARJETA.has(medio)) return medio
  if (sentido === 'sale') return 'transferencia'
  return medio === 'tarjeta' ? 'debito' : medio
}

/** El tipo de cuenta que le corresponde a cada medio, como nace un negocio nuevo. */
function tipoEsperado(medio: string): string | null {
  if (medio === 'efectivo') return 'caja'
  if (medio === 'transferencia' || medio === 'cheque') return 'banco'
  if (medio === 'debito' || medio === 'credito') return 'billetera_digital'
  return null
}

export function cuentaParaMedio(
  cuentas: Cuenta[],
  destinos: DestinoPorMedio[] | null | undefined,
  medio: string,
  sentido: SentidoDeLaPlata,
): Cuenta | null {
  const activas = ordenarCuentas(cuentas.filter((c) => c.activa))
  if (activas.length === 0) return null

  const buscado = medioConfigurado(medio, sentido)
  const configurada = (destinos ?? []).find((d) => d.medio === buscado)
  const porConfiguracion = configurada ? activas.find((c) => c.id === configurada.cuentaId) : undefined
  if (porConfiguracion) return porConfiguracion

  const tipo = tipoEsperado(buscado)
  const porTipo = tipo ? activas.find((c) => c.tipo === tipo) : undefined
  if (porTipo) return porTipo

  return activas.find((c) => c.esPrincipal) ?? activas[0]
}

/**
 * A dónde se propone mandar la plata que se levanta del cajón.
 *
 * Esa plata son billetes que se van a depositar o a guardar: el Banco primero
 * (el configurado para las transferencias, si hay), después otra caja (la caja
 * fuerte). "Transbank por cobrar" nunca se propone si hay otra: ahí no entran
 * billetes.
 */
export function cuentaParaLevantar(
  destinos: Cuenta[],
  configuracion: DestinoPorMedio[] | null | undefined,
): Cuenta | null {
  const activas = ordenarCuentas(destinos.filter((c) => c.activa))
  if (activas.length === 0) return null
  const delBanco = (configuracion ?? []).find((d) => d.medio === 'transferencia')
  return (
    activas.find((c) => c.id === delBanco?.cuentaId && c.tipo === 'banco') ??
    activas.find((c) => c.tipo === 'banco') ??
    activas.find((c) => c.tipo === 'caja') ??
    activas.find((c) => c.tipo !== 'billetera_digital') ??
    activas[0]
  )
}

/**
 * Con cuánto queda la cuenta después de sacarle `monto`, SOLO si queda en
 * negativo; null si alcanza. Es para avisar antes de pagar, no para impedirlo:
 * el saldo del sistema puede estar atrasado respecto del banco de verdad.
 */
export function saldoNegativoTrasPagar(cuenta: Cuenta | null | undefined, monto: number): number | null {
  // Sin saldo (el cajón de quien no es administrador, o quien entra solo por
  // Gastos) no hay con qué avisar.
  if (!cuenta || !(monto > 0) || typeof cuenta.saldo !== 'number') return null
  const queda = cuenta.saldo - monto
  return queda < 0 ? queda : null
}
