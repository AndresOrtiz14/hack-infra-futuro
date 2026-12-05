import type { PagoDeLaCaja, VentaDeLaCaja } from '../../api/caja-instalada'
import { RespuestaConError } from '../../api/errores'
import type { LineaVenta } from '../../api/ventas'
import { diferenciaDeRedondeo, redondearAEfectivo } from '../../lib/efectivo'
import type { Renglon } from './carrito'

/**
 * EL COBRO DE LA CAJA INSTALADA: cuánto se cobra, el vuelto, y la venta que
 * se le manda al servidor con su clave y sus dos horas.
 */

export type MedioDeLaCaja = 'efectivo' | 'debito' | 'credito' | 'fiado'
export type DocumentoDeLaCaja = 'boleta' | 'factura' | 'ticket'

/**
 * Lo que se cobra con ese medio. En efectivo, redondeado a $10 (Ley 20.956,
 * el empate a favor del cliente): no circulan monedas de $1 ni de $5. El
 * documento mantiene el total exacto.
 */
export function totalACobrar(total: number, medio: MedioDeLaCaja): number {
  return medio === 'efectivo' ? redondearAEfectivo(total) : total
}

/** "En efectivo se redondea: $20.396 más $4". `null` si no hay nada que redondear. */
export function avisoDelRedondeo(total: number, clp: (n: number) => string): string | null {
  const diferencia = diferenciaDeRedondeo(total)
  if (diferencia === 0) return null
  return `En efectivo se redondea: ${clp(total)} ${diferencia > 0 ? 'más' : 'menos'} ${clp(Math.abs(diferencia))}`
}

/** La escalera de billetes después de las decenas de mil. */
const BILLETES_GRANDES = [20_000, 50_000, 100_000]

/**
 * LOS TRES BILLETES CON QUE ES PROBABLE QUE PAGUE, siempre por encima de lo
 * que se cobra: la siguiente de cinco mil, la siguiente de diez mil y el
 * billete grande que sigue. Con $20.400 son $25.000, $30.000 y $50.000; con
 * $3.200, $5.000, $10.000 y $20.000. Lo "justo" va aparte, en su propio botón.
 */
export function billetesRapidos(aCobrar: number): number[] {
  if (!(aCobrar > 0)) return []
  const arriba = (paso: number) => Math.ceil(aCobrar / paso) * paso
  const opciones = [...new Set([arriba(5_000), arriba(10_000)])].filter((b) => b > aCobrar)
  let siguiente = Math.max(aCobrar, ...opciones)
  for (const billete of BILLETES_GRANDES) {
    if (opciones.length >= 3) break
    if (billete > siguiente) {
      opciones.push(billete)
      siguiente = billete
    }
  }
  // Pasados los cien mil, de a cincuenta mil.
  while (opciones.length < 3) {
    siguiente = Math.floor(siguiente / 50_000) * 50_000 + 50_000
    opciones.push(siguiente)
  }
  return opciones.slice(0, 3)
}

/**
 * EL VUELTO, sobre lo que de verdad se cobra (el total redondeado). `null`
 * mientras no se haya escrito con cuánto paga; si no alcanza, cuánto falta.
 */
export function vueltoDe(paga: number | null, aCobrar: number): { vuelto: number } | { falta: number } | null {
  if (paga === null) return null
  return paga >= aCobrar ? { vuelto: paga - aCobrar } : { falta: aCobrar - paga }
}

/**
 * LOS RENGLONES COMO LOS RECIBE EL SERVIDOR, iguales a los del borrador del
 * mostrador. Van con la rebaja A MANO y no con la promo: la promo la vuelve a
 * aplicar el servidor, y mandarla además la cobraría dos veces. El redondeo
 * va dentro del descuento (un servidor de antes cobra lo mismo) y dicho aparte.
 */
export function lineasDeLaVenta(cuenta: readonly Renglon[]): LineaVenta[] {
  return cuenta.map((r) => ({
    productoId: r.productoId,
    descripcion: r.descripcion,
    cantidad: r.cantidad,
    precioUnitarioBruto: r.precio,
    tasaIva: r.tasaIva,
    descuento: r.descuento + (r.redondeo ?? 0),
    ...((r.redondeo ?? 0) > 0 ? { redondeo: r.redondeo } : {}),
    unidadMedida: r.unidad,
  }))
}

/** Con qué se pagó: el total EXACTO al medio; el fiado no lleva pagos. */
export function pagosDeLaVenta(medio: MedioDeLaCaja, total: number): PagoDeLaCaja[] {
  if (medio === 'fiado' || total <= 0) return []
  return [{ medioPago: medio, monto: total }]
}

// ---------- La clave de la venta ----------

/**
 * EL INTENTO DE COBRO: la clave de la venta y la hora en que se apretó Cobrar.
 *
 * La clave es UNA por venta y se repite tal cual en cada reintento: con eso el
 * servidor reconoce que es la misma y no emite otra boleta ni cobra dos veces.
 * La hora es la del primer intento, aunque se mande más tarde.
 */
export interface IntentoDeCobro {
  clave: string
  /** Qué venta es: lo que no puede cambiar sin que sea otra venta. */
  firma: string
  hechaEn: string
  /**
   * Ya salió al servidor alguna vez. Si ese intento no se supo si llegó, el
   * servidor pudo haberle puesto su folio: esta venta ya no puede imprimirse
   * con un folio propio de la caja (ver `folios-propios.ts`).
   */
  seMando?: boolean
}

/**
 * La firma de la venta: el documento, el cliente, si es fiado y los
 * renglones. El medio de pago NO va a propósito: si el primer intento se cortó
 * y el servidor alcanzó a hacer la venta, cambiar de efectivo a débito y
 * volver a apretar tiene que encontrar ESA venta y no hacer una segunda.
 */
export function firmaDeLaVenta(input: {
  tipoDocumento: DocumentoDeLaCaja
  clienteId: string
  fiado: boolean
  lineas: readonly LineaVenta[]
}): string {
  return JSON.stringify([input.tipoDocumento, input.clienteId, input.fiado, input.lineas])
}

/** El mismo intento si es la misma venta; si cambió algo, uno nuevo con su clave y su hora. */
export function intentoParaCobrar(
  previo: IntentoDeCobro | null,
  firma: string,
  ahora: Date,
  nuevaClave: () => string,
): IntentoDeCobro {
  if (previo !== null && previo.firma === firma) return previo
  return { clave: nuevaClave(), firma, hechaEn: ahora.toISOString() }
}

/**
 * DESPUÉS DE UN CORTE, LA MISMA CUENTA SE COBRA COMO SE MANDÓ (A13, 28-11-2026).
 *
 * El fiado y la factura no van a la cola: si el intento salió y se cortó sin
 * saber si llegó, la cuenta queda armada con su clave para apretar de nuevo.
 * Si ahí se pasaba a efectivo, o de factura a boleta, la firma cambiaba, salía
 * una clave nueva y el servidor la tomaba como otra venta: si la primera sí
 * había llegado, quedaban dos (el fiado y el efectivo, la factura y la boleta).
 *
 * Con la MISMA cuenta y un intento que se mandó sin respuesta, se cobra otra
 * vez igual: si llegó, el servidor la devuelve; si no, la hace. Una cuenta con
 * otros renglones es otra venta y sigue como siempre, y si el intento nunca
 * salió (sin internet desde antes), cambiar de medio no duplica nada.
 *
 * Devuelve lo que se le dice al cajero, o `null` si se puede cobrar.
 */
export function cambioTrasUnCorte(previo: IntentoDeCobro | null, firma: string): string | null {
  if (previo === null || previo.seMando !== true || previo.firma === firma) return null
  const antes = leerFirma(previo.firma)
  const ahora = leerFirma(firma)
  if (antes === null || ahora === null || antes.cuenta !== ahora.cuenta) return null
  const documento = antes.tipoDocumento === 'factura' ? 'factura' : antes.tipoDocumento === 'ticket' ? 'comprobante interno' : 'boleta'
  const como = `${antes.fiado ? 'al fiado, ' : ''}con ${documento}`
  const mismoCliente = antes.clienteId === ahora.clienteId ? '' : ' y al mismo cliente'
  return `Esta venta ya se mandó ${como}, y se cortó antes de saber si llegó. Para no hacerla dos veces, cóbrala otra vez ${como}${mismoCliente}: si había llegado, el sistema la reconoce.`
}

/** Las partes de la firma (ver `firmaDeLaVenta`), o `null` si no se puede leer. */
function leerFirma(firma: string): { tipoDocumento: string; clienteId: string; fiado: boolean; cuenta: string } | null {
  try {
    const partes: unknown = JSON.parse(firma)
    if (!Array.isArray(partes) || partes.length !== 4) return null
    const [tipoDocumento, clienteId, fiado, lineas] = partes as [unknown, unknown, unknown, unknown]
    return { tipoDocumento: String(tipoDocumento), clienteId: String(clienteId), fiado: fiado === true, cuenta: JSON.stringify(lineas) }
  } catch {
    return null
  }
}

/**
 * QUÉ HACER CON EL INTENTO SI EL COBRO FALLA.
 *
 * - El servidor contestó que no (un 4xx: la caja cerrada, el tope del fiado,
 *   los pagos que no cuadran con la boleta): no hizo la venta, y el próximo
 *   intento es otro, con su propia clave. Con la de antes el servidor podría
 *   devolver el borrador que quedó de este rechazo.
 * - No se supo (sin internet, se cortó, el servidor se cayó): puede que la
 *   venta SÍ haya quedado hecha. El intento se conserva, y apretar de nuevo
 *   manda la misma clave: si estaba hecha, el servidor la devuelve.
 */
export function intentoTrasElError(error: unknown): 'olvidar' | 'conservar' {
  return error instanceof RespuestaConError && error.status >= 400 && error.status < 500 ? 'olvidar' : 'conservar'
}

/** Lo que se le muestra a la persona cuando el cobro no sale. */
export function mensajeDelError(error: unknown, enLinea: boolean): string {
  if (!enLinea) {
    return 'Se cortó internet y no se supo si la venta llegó. Revisa la conexión y vuelve a apretar Cobrar: la venta queda armada y no se cobra dos veces.'
  }
  if (error instanceof RespuestaConError) return error.message
  if (error instanceof Error && error.message) return error.message
  return 'No se pudo cobrar. Vuelve a intentar.'
}

/**
 * LA VENTA COMPLETA PARA `POST /ventas/de-la-caja`.
 *
 * En efectivo el pago lleva el total exacto y las monedas del redondeo van en
 * `redondeoEfectivo`, que es como el servidor las anota en la caja. Sin
 * cliente no se manda nada y el servidor la deja al Consumidor Final.
 */
export function ventaDeLaCaja(input: {
  intento: IntentoDeCobro
  enviadaEn: Date
  tipoDocumento: DocumentoDeLaCaja
  clienteId: string
  cuenta: readonly Renglon[]
  /** El total de la cuenta CON las promociones: es lo que dice el documento. */
  total: number
  medio: MedioDeLaCaja
  autorizacionDescuentoId?: string
}): VentaDeLaCaja {
  const redondeo = input.medio === 'efectivo' ? diferenciaDeRedondeo(input.total) : 0
  return {
    claveIdempotencia: input.intento.clave,
    hechaEn: input.intento.hechaEn,
    enviadaEn: input.enviadaEn.toISOString(),
    tipoDocumento: input.tipoDocumento,
    ...(input.clienteId !== '' ? { clienteId: input.clienteId } : {}),
    lineas: lineasDeLaVenta(input.cuenta),
    ...(input.autorizacionDescuentoId ? { autorizacionDescuentoId: input.autorizacionDescuentoId } : {}),
    pagos: pagosDeLaVenta(input.medio, input.total),
    ...(redondeo !== 0 && input.total > 0 ? { redondeoEfectivo: redondeo } : {}),
  }
}

// ---------- El intento, guardado ----------

/**
 * EL INTENTO SOBREVIVE A UN F5. Si el cobro se cortó y la venta quedó hecha
 * del otro lado, recargar la página no puede inventar una clave nueva: el
 * siguiente "Cobrar" tiene que mandar la misma y encontrar esa venta. NO se
 * borra al cerrar sesión, igual que los cobros pendientes del mostrador: es
 * plata que todavía no se sabe si entró.
 */
export const CLAVE_DEL_INTENTO = 'gestio.caja-instalada.intento'

type AlmacenDelIntento = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function almacen(): AlmacenDelIntento | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function guardarIntento(negocio: string, intento: IntentoDeCobro | null, a = almacen()): void {
  try {
    if (intento === null) a?.removeItem(CLAVE_DEL_INTENTO)
    else a?.setItem(CLAVE_DEL_INTENTO, JSON.stringify({ negocio, ...intento }))
  } catch {
    // Sin almacenamiento queda en memoria, que alcanza mientras no se recargue.
  }
}

export function leerIntento(negocio: string, a = almacen()): IntentoDeCobro | null {
  try {
    const crudo = a?.getItem(CLAVE_DEL_INTENTO)
    if (!crudo) return null
    const g = JSON.parse(crudo) as Partial<IntentoDeCobro> & { negocio?: string }
    if (g.negocio !== negocio || !g.clave || !g.firma || !g.hechaEn) return null
    return { clave: g.clave, firma: g.firma, hechaEn: g.hechaEn, ...(g.seMando ? { seMando: true } : {}) }
  } catch {
    return null
  }
}
