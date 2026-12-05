/**
 * LO QUE SE DEVUELVE CON UNA NOTA DE CRÉDITO, Y CÓMO.
 *
 * La pantalla armaba la nota a ojo y se equivocaba justo en lo que toca plata:
 * lo vendido por kilo no se podía devolver (el campo frenaba 0,5), en una venta
 * con promoción acreditaba el precio de lista, en una venta fiada sacaba
 * efectivo del cajón y la deuda seguía igual, y una devolución parcial le
 * decía al SII que se anulaba la boleta entera. Acá vive esa regla, sin
 * pantalla, para poder probarla con los casos del mostrador.
 */
import type { CrearNCInput, LineaNC } from '../api/notas-credito'
import { nombreDelDocumento } from './estado-venta'
import { lineaTotal } from './precios'

/** Un renglón de la venta, tal como lo trae el servidor. */
export interface LineaVendida {
  id: string
  productoId: string | null
  descripcion: string
  cantidad: number
  unidadMedida?: string
  precioUnitario: number
  precioUnitarioBruto: number | null
  tasaIva: number | string
  /** Rebaja de la línea en pesos con IVA (la promoción va acá). */
  descuento?: number
  /** El casco: la garantía de un envase retornable. Un backend anterior no la manda. */
  garantiaEnvase?: boolean
}

/** Lo que la nota necesita saber de la venta. */
export interface VentaADevolver {
  id: string
  tipoDocumento: string
  estado: string
  formaPago?: string
  /**
   * Con qué entró la plata ('efectivo', 'debito', 'credito'...). Solo viene en
   * el DETALLE de la venta, nunca en el listado: por eso la pantalla lo pide
   * aparte antes de proponer por dónde devolver.
   */
  medioPago?: string | null
  /** Plata ya devuelta con notas de crédito anteriores. */
  acreditado?: number
  totales: { total: number }
  lineas: LineaVendida[]
}

/** Cuánto se devuelve de cada renglón, por id de renglón. */
export type Cantidades = Record<string, number>

/**
 * LO QUE TODAVÍA SE PUEDE DEVOLVER DE ESTA VENTA.
 *
 * El servidor no deja acreditar más de lo que se cobró, sumando las notas
 * anteriores. Sin mirar esto la pantalla ofrecía devolver todo otra vez y la
 * nota fallaba siempre.
 */
export function saldoPorDevolver(venta: Pick<VentaADevolver, 'acreditado' | 'totales'>): number {
  return Math.max(0, venta.totales.total - (venta.acreditado ?? 0))
}

/**
 * POR QUÉ NO SE LE PUEDE HACER UNA NOTA A ESTA VENTA, O `null` si se puede.
 *
 * Son los dos casos que el servidor rechaza siempre, dichos antes de que la
 * persona arme la devolución entera y reciba un error al final:
 * - La venta ya se devolvió entera.
 * - La boleta o factura que el SII todavía no acepta: la nota tiene que llevar
 *   el folio aceptado. El comprobante interno no pasa por el SII, así que no
 *   espera nada.
 */
export function porQueNoAdmiteNota(venta: VentaADevolver, folios: { faltan?: boolean } = {}): string | null {
  if ((venta.acreditado ?? 0) > 0 && saldoPorDevolver(venta) === 0) {
    return 'Esta venta ya se devolvió entera: no queda nada por devolver.'
  }
  if (venta.tipoDocumento !== 'ticket' && venta.estado !== 'congelada') {
    const nombre = nombreDelDocumento(venta.tipoDocumento).toLowerCase()
    return `El SII todavía no acepta esta ${nombre}. La nota de crédito se puede hacer cuando la acepte: vuelve a intentarlo más tarde.`
  }
  // SIN FOLIOS DE NOTA DE CRÉDITO NO SE DEVUELVE NADA: la nota no llegaría
  // nunca al SII, que seguiría viendo la venta entera. Se dice acá, antes de
  // que salga el dinero. El comprobante interno no va al SII y no los necesita.
  if (venta.tipoDocumento !== 'ticket' && folios.faltan === true) {
    return FALTAN_FOLIOS_DE_NOTA
  }
  return null
}

/** Lo que se le dice a quien devuelve cuando el negocio no tiene folios de nota de crédito. */
export const FALTAN_FOLIOS_DE_NOTA =
  'No te quedan folios de nota de crédito para el SII, así que esta devolución todavía no se puede hacer. ' +
  'No devuelvas el dinero: primero hay que cargar folios de nota de crédito en Configuración, pestaña SII.'

/** Lo que se agrega a la venta en el desplegable, para no elegirla a ciegas. */
export function avisoEnElDesplegable(venta: VentaADevolver): string | null {
  if ((venta.acreditado ?? 0) > 0 && saldoPorDevolver(venta) === 0) return 'ya devuelta'
  if (venta.tipoDocumento !== 'ticket' && venta.estado !== 'congelada') return 'esperando al SII'
  return null
}

/** Las unidades que se cuentan de a una. Lo demás (kg, lt) admite decimales. */
const POR_UNIDAD = new Set(['', 'un', 'u', 'unidad', 'unidades'])

/**
 * ¿Este renglón se puede devolver en pedazos? El pan y las cecinas se venden
 * por kilo: medio kilo tiene que poder volver. Una cerveza no.
 */
export function admiteDecimales(linea: Pick<LineaVendida, 'cantidad' | 'unidadMedida'>): boolean {
  return !Number.isInteger(linea.cantidad) || !POR_UNIDAD.has((linea.unidadMedida ?? '').trim().toLowerCase())
}

/**
 * LEE LA CANTIDAD QUE SE ESCRIBIÓ, con coma como se escribe en Chile.
 *
 * Devuelve `null` cuando lo escrito no es una cantidad: la pantalla ignora esa
 * tecla. Lo vacío vale cero. "0," a medio escribir vale cero, para que se pueda
 * seguir tecleando. El punto también sirve de coma, porque el teclado numérico
 * de algunas tablets solo trae punto. No lleva separador de miles: nadie
 * devuelve mil kilos, y así "1.5" no puede leerse como mil quinientos.
 */
export function leerCantidad(texto: string, conDecimales: boolean): number | null {
  const t = texto.trim()
  const m = (conDecimales ? /^(\d*)(?:[.,](\d{0,3}))?$/ : /^(\d*)$/).exec(t)
  if (m === null) return null
  const n = Number(`${m[1] || '0'}.${m[2] || '0'}`)
  return Number.isFinite(n) ? n : null
}

/** La cantidad para el campo: "0,5", "6". */
export function cantidadEnTexto(n: number): string {
  return String(n).replace('.', ',')
}

/**
 * LA PARTE DE LA REBAJA QUE LE TOCA A LO QUE SE DEVUELVE.
 *
 * Si se devuelve el renglón entero, va la rebaja entera: la nota acredita
 * exactamente lo que se cobró. Si se devuelve una parte, la rebaja se reparte
 * en proporción, redondeada hacia arriba: devolviendo de a poco, lo acreditado
 * no pasa lo que el cliente pagó.
 */
export function descuentoQueSeDevuelve(linea: LineaVendida, cantidad: number): number {
  const descuento = linea.descuento ?? 0
  if (descuento <= 0 || linea.precioUnitarioBruto == null || cantidad <= 0) return 0
  if (cantidad >= linea.cantidad) return descuento
  const proporcional = Math.ceil((descuento * cantidad) / linea.cantidad - 1e-9)
  return Math.min(proporcional, Math.round(linea.precioUnitarioBruto * cantidad))
}

/**
 * LO QUE SE LE DEVUELVE POR ESE RENGLÓN: lo que de verdad pagó.
 *
 * Con precio de góndola, es la misma cuenta que hizo la venta (precio por
 * cantidad, redondeado al peso, menos la rebaja). Sin rebaja, una venta con
 * promoción acreditaba el precio de lista y se devolvía plata que nunca entró.
 */
export function montoQueSeDevuelve(linea: LineaVendida, cantidad: number): number {
  if (cantidad <= 0) return 0
  if (linea.precioUnitarioBruto == null) return Math.round(linea.precioUnitario * cantidad)
  return lineaTotal({
    precio: linea.precioUnitarioBruto,
    cantidad,
    descuento: descuentoQueSeDevuelve(linea, cantidad),
    tasaIva: String(linea.tasaIva),
  })
}

/** Los renglones de la nota, con la rebaja que les toca y su unidad. */
export function lineasDeLaNota(venta: VentaADevolver, cantidades: Cantidades): LineaNC[] {
  return venta.lineas
    .filter((l) => (cantidades[l.id] ?? 0) > 0)
    .map((l) => {
      const cantidad = cantidades[l.id] ?? 0
      const descuento = descuentoQueSeDevuelve(l, cantidad)
      return {
        descripcion: l.descripcion,
        cantidad,
        // A precio bruto, igual que la venta: así acredita peso a peso.
        ...(l.precioUnitarioBruto != null
          ? { precioUnitarioBruto: l.precioUnitarioBruto }
          : { precioUnitario: l.precioUnitario }),
        ...(descuento > 0 ? { descuento } : {}),
        tasaIva: String(l.tasaIva) === '0' ? '0' : '19',
        productoId: l.productoId,
        // Medio kilo es "0,5 kg" también en la nota, como en la boleta.
        ...(l.unidadMedida ? { unidadMedida: l.unidadMedida } : {}),
        // La devolución del casco también es garantía, sin IVA.
        ...(l.garantiaEnvase ? { garantiaEnvase: true } : {}),
      }
    })
}

/** ¿Se devuelve todo lo que se vendió, y es la primera devolución? */
export function devuelveTodo(venta: VentaADevolver, cantidades: Cantidades): boolean {
  return (venta.acreditado ?? 0) === 0 && venta.lineas.every((l) => (cantidades[l.id] ?? 0) === l.cantidad)
}

/**
 * QUÉ LE DICE LA NOTA AL SII.
 *
 * Anular es para la devolución de todo. Una parte (o lo que queda después de
 * una devolución anterior) corrige los montos: decirle "anula" al SII por dos
 * cervezas de seis es declarar anulada una boleta que sigue valiendo.
 */
export function codigoDeReferencia(
  venta: VentaADevolver,
  cantidades: Cantidades,
): CrearNCInput['CodigoReferenciaSii'] {
  return devuelveTodo(venta, cantidades) ? 'anula' : 'corrige_montos'
}

export type FormaDevolucion = 'efectivo' | 'tarjeta' | 'a_favor'

export interface OpcionDeDevolucion {
  id: FormaDevolucion
  label: string
  ayuda: string
}

const EFECTIVO: OpcionDeDevolucion = {
  id: 'efectivo',
  label: 'Efectivo de la caja',
  ayuda: 'Sale del cajón y se descuenta de la caja.',
}

const TARJETA: OpcionDeDevolucion = {
  id: 'tarjeta',
  label: 'A la tarjeta',
  ayuda: 'Anula el cobro en la máquina de tarjetas con la misma tarjeta; acá queda registrado.',
}

const A_FAVOR: OpcionDeDevolucion = {
  id: 'a_favor',
  label: 'Queda a favor',
  ayuda: 'No sale plata: le queda saldo para su próxima compra.',
}

/**
 * CÓMO SE LE PUEDE DEVOLVER LA PLATA, Y CUÁL SE PROPONE.
 *
 * La regla es una sola: la plata vuelve por donde entró.
 *
 * - Pagada con tarjeta: a la tarjeta. Sacar billetes del cajón por una venta
 *   que entró por la máquina deja el cajón corto y la cuenta de tarjeta
 *   intacta.
 * - Venta fiada (todavía sin cobrar): se baja la deuda. Sacar efectivo
 *   por una venta que nunca trajo plata dejaba la caja corta y la deuda igual.
 *   El efectivo queda para cuando ya pagó.
 * - Cliente con nombre que pagó: efectivo, o que le quede a favor.
 * - Boleta de mostrador (consumidor final): sin "a favor". Dejaba un saldo en
 *   una cuenta que es de todos y de nadie, que nadie iba a ver.
 *
 * `cliente` es `undefined` mientras no se sabe quién es: se ofrece solo lo
 * seguro. Y `medioPago` solo viene en el detalle de la venta, así que mientras
 * no llegue, una venta con tarjeta se ve como una al contado.
 */
export function formasDeDevolver(
  venta: Pick<VentaADevolver, 'formaPago' | 'medioPago'>,
  cliente: { esConsumidorFinal: boolean } | null | undefined,
): { opciones: OpcionDeDevolucion[]; porDefecto: FormaDevolucion } {
  const conTarjeta = venta.medioPago === 'debito' || venta.medioPago === 'credito'
  const fiada = venta.medioPago == null && venta.formaPago === 'credito'
  const opciones: OpcionDeDevolucion[] = []
  if (conTarjeta) opciones.push(TARJETA)
  if (fiada) {
    opciones.push({
      ...A_FAVOR,
      label: 'Bajar la deuda',
      ayuda: 'No sale plata del cajón: se descuenta de lo que debe en el fiado.',
    })
    opciones.push({ ...EFECTIVO, ayuda: 'Sale del cajón. Úsalo solo si ya te pagó esta venta.' })
  } else {
    opciones.push(EFECTIVO)
    if (cliente != null && !cliente.esConsumidorFinal) opciones.push(A_FAVOR)
  }
  return { opciones, porDefecto: conTarjeta ? 'tarjeta' : fiada ? 'a_favor' : 'efectivo' }
}

/** Lo que se le pide al servidor, sin la fecha. */
export type PedidoDeNota = Omit<CrearNCInput, 'fecha' | 'lineas' | 'formaDevolucion'> & {
  formaDevolucion: FormaDevolucion
  lineas: LineaNC[]
}

/** Un borrador de nota tal como lo lista el servidor. */
export interface BorradorGuardado {
  id: string
  comprobanteId?: unknown
  /** El local de la nota: un borrador de otro local no se emite desde acá. */
  sucursalId?: string | null
  motivo?: string
  formaDevolucion?: string
  /** 1 anula, 2 corrige texto, 3 corrige montos. Un servidor viejo no lo manda. */
  codRef?: number
  lineas?: {
    productoId?: string | null
    descripcion: string
    cantidad: number
    precioUnitario?: number
    precioUnitarioBruto?: number | null
    tasaIva: number | string
    descuento?: number
  }[]
}

const CODIGO_DEL_SII: Record<CrearNCInput['CodigoReferenciaSii'], number> = {
  anula: 1,
  corrige_texto: 2,
  corrige_montos: 3,
}

function claveDeLinea(l: NonNullable<BorradorGuardado['lineas']>[number]): string {
  const bruto = l.precioUnitarioBruto ?? null
  return JSON.stringify([
    l.productoId ?? null,
    l.descripcion,
    Number(l.cantidad),
    String(l.tasaIva) === '0' ? '0' : '19',
    bruto,
    bruto === null ? (l.precioUnitario ?? null) : null,
    l.descuento ?? 0,
  ])
}

/**
 * ¿ESTE BORRADOR ES LO QUE LA PERSONA PIDE AHORA?
 *
 * Cuando la emisión falla, el borrador queda guardado y al reintentar se reusa
 * para no apilar copias. Pero se reusaba sin mirar: si la persona había bajado
 * lo que se devuelve o elegido "a favor", salía el borrador viejo por el total
 * y en efectivo. Solo es el mismo si coincide en todo lo que toca plata o va
 * al SII. Lo que el servidor no dice (uno viejo, sin la forma de devolver) no
 * se da por igual.
 */
export function esElMismoPedido(borrador: BorradorGuardado, pedido: PedidoDeNota): boolean {
  if (borrador.comprobanteId !== pedido.comprobanteId) return false
  if (borrador.formaDevolucion !== pedido.formaDevolucion) return false
  if (borrador.codRef !== CODIGO_DEL_SII[pedido.CodigoReferenciaSii]) return false
  if ((borrador.motivo ?? '').trim() !== pedido.motivo.trim()) return false
  const guardadas = (borrador.lineas ?? []).map(claveDeLinea).sort()
  const pedidas = pedido.lineas.map(claveDeLinea).sort()
  return guardadas.length === pedidas.length && guardadas.every((k, i) => k === pedidas[i])
}

/**
 * QUÉ HACER CON LOS BORRADORES DE ESA VENTA ANTES DE EMITIR.
 *
 * El que es igual a lo pedido se reusa. Los demás de la misma venta se
 * descartan: son intentos que no salieron con otra cantidad u otra forma, y
 * dejarlos en la lista con su botón "Emitir" es dejar a mano una devolución
 * que nadie pidió.
 */
export function queHacerConLosBorradores(
  borradores: BorradorGuardado[],
  pedido: PedidoDeNota,
): { reusar: string | null; descartar: string[] } {
  const vistos = new Set<string>()
  const deLaVenta = borradores.filter((b) => {
    if (b.comprobanteId !== pedido.comprobanteId || vistos.has(b.id)) return false
    vistos.add(b.id)
    return true
  })
  const igual = deLaVenta.find((b) => esElMismoPedido(b, pedido))
  return {
    reusar: igual?.id ?? null,
    descartar: deLaVenta.filter((b) => b !== igual).map((b) => b.id),
  }
}

/** El borrador recién creado, anotado como lo listaría el servidor. */
export function borradorDelPedido(id: string, pedido: PedidoDeNota): BorradorGuardado {
  return {
    id,
    comprobanteId: pedido.comprobanteId,
    motivo: pedido.motivo,
    formaDevolucion: pedido.formaDevolucion,
    codRef: CODIGO_DEL_SII[pedido.CodigoReferenciaSii],
    lineas: pedido.lineas,
  }
}
