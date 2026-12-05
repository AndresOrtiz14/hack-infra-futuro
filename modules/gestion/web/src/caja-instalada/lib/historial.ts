import { totalLinea, type LineaVentaResumen } from '../../api/ventas'
import { esVentaVigente } from '../../lib/estado-venta'
import { cantidad } from '../../lib/format'

/**
 * EL HISTORIAL DE LA CAJA: las ventas del día, una por fila, como las lee el
 * que atiende.
 */

/** Los medios por los que se pregunta, en el orden en que se dicen. */
export const MEDIOS_DEL_HISTORIAL = ['efectivo', 'debito', 'credito', 'transferencia', 'fiado'] as const
export type MedioDelHistorial = (typeof MEDIOS_DEL_HISTORIAL)[number]

const NOMBRE: Record<MedioDelHistorial, string> = {
  efectivo: 'Efectivo',
  debito: 'Débito',
  credito: 'Crédito',
  transferencia: 'Transferencia',
  fiado: 'Fiado',
}

export function nombreDelMedio(medio: MedioDelHistorial): string {
  return NOMBRE[medio]
}

/**
 * CON QUÉ SE PAGÓ CADA VENTA.
 *
 * El listado de ventas no trae el medio (sale de tesorería, una consulta por
 * fila). Pero sí se puede pedir el listado filtrado por medio, que el servidor
 * resuelve de una vez: se pide uno por medio y se cruza por id. La venta
 * pagada con dos medios aparece en los dos y se lee "Efectivo + Débito".
 */
export function medioDeCadaVenta(porMedio: ReadonlyArray<{ medio: MedioDelHistorial; ids: readonly string[] }>): Map<string, string> {
  const medios = new Map<string, MedioDelHistorial[]>()
  for (const medio of MEDIOS_DEL_HISTORIAL) {
    for (const id of porMedio.find((p) => p.medio === medio)?.ids ?? []) {
      medios.set(id, [...(medios.get(id) ?? []), medio])
    }
  }
  return new Map([...medios].map(([id, lista]) => [id, lista.map(nombreDelMedio).join(' + ')]))
}

interface VentaDelHistorial {
  tipoDocumento: string
  correlativo: number
  folio: number | null
  folioAsignado?: number | null
  estado: string
  estadoSii?: string | null
  clienteId: string
  receptor?: { razonSocial: string | null } | null
}

/**
 * "Boleta 3812", "Factura 412" o "Interno 12". El número es el folio del SII,
 * que es el que lleva el papel; sin folio, el correlativo de la venta.
 */
export function documentoDeLaVenta(v: VentaDelHistorial): string {
  const numero = v.folioAsignado ?? v.folio ?? v.correlativo
  if (v.tipoDocumento === 'factura') return `Factura ${numero}`
  if (v.tipoDocumento === 'ticket') return `Interno ${v.correlativo}`
  return `Boleta ${numero}`
}

export type TonoDelEstado = 'ok' | 'error' | 'alerta' | 'gris'

/**
 * LA COLUMNA "BOLETA": en qué quedó el documento, en una palabra. La
 * vigente es "Emitida" aunque el SII todavía no conteste: para el que atiende
 * la boleta salió. Lo que pide que alguien haga algo va en rojo o ámbar.
 */
export function estadoDeLaBoleta(v: Pick<VentaDelHistorial, 'estado' | 'estadoSii' | 'tipoDocumento'>): { texto: string; tono: TonoDelEstado } {
  if (v.estado === 'anulada') return { texto: 'Anulada', tono: 'error' }
  if (v.estado === 'rechazada') return { texto: 'Rechazada', tono: 'error' }
  if (!esVentaVigente(v.estado)) return { texto: 'Sin terminar', tono: 'gris' }
  if (v.tipoDocumento !== 'ticket' && v.estadoSii === 'trabada') return { texto: 'Trabada', tono: 'error' }
  if (v.tipoDocumento !== 'ticket' && v.estadoSii === 'sin_boleta') return { texto: 'Sin boleta', tono: 'alerta' }
  return { texto: 'Emitida', tono: 'ok' }
}

/** A nombre de quién: la razón social de la factura, el cliente, o el Consumidor final. */
export function clienteDeLaVenta(v: Pick<VentaDelHistorial, 'clienteId' | 'receptor'>, clientes: ReadonlyMap<string, { nombre: string; esConsumidorFinal: boolean }>): string {
  if (v.receptor?.razonSocial) return v.receptor.razonSocial
  const c = clientes.get(v.clienteId)
  if (c === undefined || c.esConsumidorFinal) return 'Consumidor final'
  return c.nombre
}


/**
 * LAS QUE ESPERAN INTERNET EN EL HISTORIAL (30-10-2026): van arriba, con el
 * mismo filtro de medio y la misma búsqueda que las demás (el cliente o el
 * monto; no tienen boleta todavía). Se muestran siempre, también mirando
 * ayer: son las que piden que alguien haga algo.
 */
export function lasQueEsperan<
  V extends { vista: { medio: string; cliente: string | null; total: number; folio?: number | null } },
>(ventas: readonly V[], filtro: { medio: string; busca: string }): V[] {
  const busca = filtro.busca.trim().toLowerCase()
  const digitos = busca.replace(/\D/g, '')
  return ventas.filter((v) => {
    if (filtro.medio !== '' && v.vista.medio !== filtro.medio) return false
    if (busca === '') return true
    const cliente = (v.vista.cliente ?? 'consumidor final').toLowerCase()
    // La que salió con folio propio se encuentra también por el número de su boleta.
    const folio = v.vista.folio != null && digitos !== '' && String(v.vista.folio).includes(digitos)
    return cliente.includes(busca) || folio || (digitos !== '' && String(v.vista.total).includes(digitos))
  })
}

/**
 * LA COLUMNA DEL DOCUMENTO DE UNA VENTA QUE ESPERA: "Boleta 1203" si salió
 * sin internet con folio propio (el papel ya es esa boleta), "Por emitir" si
 * salió el comprobante provisorio.
 */
export function documentoDeLaQueEspera(vista: { folio?: number | null }): string {
  return vista.folio != null ? `Boleta ${vista.folio}` : 'Por emitir'
}

/**
 * EL DETALLE DE LA COMPRA (15-11-2026): lo que se ve al tocar una fila del
 * Historial. Qué se llevó, a cuánto, y con qué pagó. La venta del servidor y
 * la que espera internet llegan con formas distintas; las dos se leen igual.
 */
export interface RenglonDelDetalle {
  clave: string
  /** "2", "0,5 kg". */
  cantidad: string
  descripcion: string
  /** El precio de góndola, IVA incluido. `null` en una línea vieja sin precio bruto. */
  precioUnitario: number | null
  /** La promoción o el descuento de la línea, en pesos. 0 si no tuvo. */
  rebaja: number
  /** Lo que se cobró por el renglón: lo mismo que dice el papel. */
  total: number
}

export interface DetalleDeLaCompra {
  titulo: string
  /** ISO. */
  cuando: string
  cliente: string
  /** "Débito", "Efectivo + Débito", o `null` si todavía no se sabe. */
  medio: string | null
  /** "Visa terminada en 4242", cuando el cobro pasó por la máquina. */
  tarjeta: string | null
  atendio: string | null
  renglones: RenglonDelDetalle[]
  total: number
  /** Lo devuelto con notas de crédito. */
  devuelto: number
  /** Lo que se cobró en efectivo cuando no es el total (redondeo a $10); `null` si es igual. */
  seCobro: number | null
  /** Con cuánto pagó en efectivo y el vuelto. Solo lo guarda la venta hecha sin internet. */
  pago: { paga: number; vuelto: number } | null
}

/** El nombre de un medio de pago, también de uno que el Historial no filtra ("cheque"). */
function nombreDeCualquierMedio(medio: string): string {
  if ((MEDIOS_DEL_HISTORIAL as readonly string[]).includes(medio)) return NOMBRE[medio as MedioDelHistorial]
  const texto = medio.replace(/_/g, ' ')
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

interface VentaConDetalle extends VentaDelHistorial {
  fecha: string
  formaPago?: string | null
  medioPago?: string | null
  tarjeta?: { marca: string | null; ultimos4: string | null } | null
  vendedor?: string | null
  acreditado?: number
  lineas: LineaVentaResumen[]
  totales: { total: number }
}

/**
 * EL DETALLE DE UNA VENTA DEL SERVIDOR. El medio sale del detalle
 * (`consultar`); mientras llega, del cruce de listados (`medioDelListado`).
 */
export function detalleDeLaVenta(
  v: VentaConDetalle,
  clientes: ReadonlyMap<string, { nombre: string; esConsumidorFinal: boolean }>,
  medioDelListado?: string | null,
): DetalleDeLaCompra {
  const medio = v.medioPago
    ? nombreDeCualquierMedio(v.medioPago)
    : medioDelListado || (v.formaPago === 'credito' ? 'Fiado' : null)
  const t = v.tarjeta
  return {
    titulo: documentoDeLaVenta(v),
    cuando: v.fecha,
    cliente: clienteDeLaVenta(v, clientes),
    medio,
    tarjeta: t?.ultimos4 ? `${t.marca || 'Tarjeta'} terminada en ${t.ultimos4}` : null,
    atendio: v.vendedor || null,
    renglones: v.lineas.map((l) => ({
      clave: l.id,
      cantidad: cantidad(l.cantidad, l.unidadMedida),
      descripcion: l.descripcion,
      precioUnitario: l.precioUnitarioBruto,
      rebaja: Math.max(0, l.descuento ?? 0),
      total: totalLinea(l),
    })),
    total: v.totales.total,
    devuelto: Math.max(0, v.acreditado ?? 0),
    seCobro: null,
    pago: null,
  }
}

interface VentaQueEsperaConDetalle {
  clave: string
  venta: { hechaEn: string }
  vista: {
    total: number
    aCobrar: number
    medio: string
    cliente: string | null
    paga: number | null
    folio?: number | null
    lineas: ReadonlyArray<{ descripcion: string; cantidad: number; unidad: string; precioUnitario: number; total: number }>
  }
}

/**
 * EL DETALLE DE UNA VENTA QUE ESPERA INTERNET: lo que se guardó en el
 * computador al venderla. La rebaja es la diferencia entre el precio por la
 * cantidad y lo cobrado, como en el papel.
 */
export function detalleDeLaQueEspera(v: VentaQueEsperaConDetalle): DetalleDeLaCompra {
  const { vista } = v
  const efectivo = vista.medio === 'efectivo'
  return {
    titulo: vista.folio != null ? `Boleta ${vista.folio}` : 'Venta por emitir',
    cuando: v.venta.hechaEn,
    cliente: vista.cliente ?? 'Consumidor final',
    medio: nombreDeCualquierMedio(vista.medio),
    tarjeta: null,
    atendio: null,
    renglones: vista.lineas.map((l, i) => ({
      clave: `${v.clave}:${i}`,
      cantidad: cantidad(l.cantidad, l.unidad),
      descripcion: l.descripcion,
      precioUnitario: l.precioUnitario,
      rebaja: Math.max(0, Math.round(l.precioUnitario * l.cantidad) - l.total),
      total: l.total,
    })),
    total: vista.total,
    devuelto: 0,
    seCobro: vista.aCobrar !== vista.total ? vista.aCobrar : null,
    pago:
      efectivo && vista.paga != null && vista.paga >= vista.aCobrar
        ? { paga: vista.paga, vuelto: vista.paga - vista.aCobrar }
        : null,
  }
}
