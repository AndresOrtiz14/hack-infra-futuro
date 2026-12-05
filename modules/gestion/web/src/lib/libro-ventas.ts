import type { FilaLibroCompras, FilaLibroVentas } from '../api/reportes'
import type { LocalActivo } from '../api/sucursales'
import type { Columna } from './exportar'

/**
 * LAS COLUMNAS DEL LIBRO DE VENTAS QUE SE LE MANDA AL CONTADOR.
 *
 * EL FOLIO ES SOLO EL FOLIO. La columna caía al número interno cuando el
 * documento todavía no tenía folio, y el contador leía folio 1, 2, 3 donde la
 * boleta del cliente dice 801, 802: un número que el SII no conoce, en la
 * columna que él declara. Ahora el folio va vacío si no lo hay, y el número
 * interno va en su propia columna, para poder ubicar la venta igual.
 */
/**
 * CÓMO SE LLAMA CADA DOCUMENTO EN EL LIBRO. Desde el 19-10 el libro trae también
 * las notas de crédito (en negativo, restan) y de débito (suman), y
 * "nota_credito" es una clave interna, no un nombre.
 */
const NOMBRE_EN_EL_LIBRO: Record<string, string> = {
  boleta: 'Boleta',
  factura: 'Factura',
  nota_credito: 'Nota de crédito',
  nota_debito: 'Nota de débito',
}

export function nombreEnElLibro(tipoDocumento: string): string {
  return NOMBRE_EN_EL_LIBRO[tipoDocumento] ?? tipoDocumento
}

/**
 * EL TIPO DE CADA DOCUMENTO ANTE EL SII (revisión del 28-11-2026, #63). La
 * columna "Documento" decía "Boleta" también para la boleta exenta, y
 * "Factura" para la exenta: el contador las separaba a mano, porque se
 * declaran por separado.
 */
const TIPO_ANTE_EL_SII: Record<number, string> = {
  39: 'Boleta',
  41: 'Boleta exenta',
  33: 'Factura',
  34: 'Factura exenta',
  61: 'Nota de crédito',
  56: 'Nota de débito',
  52: 'Guía de despacho',
}

/**
 * El código del SII de una fila: el de su documento, o el que le toca si no lo
 * tiene todavía (la misma regla que la hoja "Para el contador" del Excel).
 */
export function codigoSii(f: Pick<FilaLibroVentas, 'tipoDocumento' | 'neto' | 'exento' | 'tipoDte'>): number {
  if (f.tipoDte != null) return f.tipoDte
  const exenta = f.neto === 0 && f.exento !== 0
  if (f.tipoDocumento === 'nota_credito') return 61
  if (f.tipoDocumento === 'nota_debito') return 56
  if (f.tipoDocumento === 'factura') return exenta ? 34 : 33
  return exenta ? 41 : 39
}

/** "Boleta exenta (41)": el tipo en palabras y su código, como lo pide el contador. */
export function tipoAnteElSii(f: Pick<FilaLibroVentas, 'tipoDocumento' | 'neto' | 'exento' | 'tipoDte'>): string {
  const codigo = codigoSii(f)
  return `${TIPO_ANTE_EL_SII[codigo] ?? 'Documento'} (${codigo})`
}

/**
 * SI LA FILA CUENTA PARA LO QUE SE DECLARA (revisión del 28-11-2026, #60). No
 * cuentan la anulada, la que el SII rechazó (tomó folio, pero no es una venta)
 * ni la nota que nunca llegó a ser documento ante el SII. Van en el archivo,
 * marcadas, para que el folio figure, pero no suman.
 */
export function cuentaParaElContador(f: Pick<FilaLibroVentas, 'anulada' | 'estado' | 'sinDocumentoSii'>): boolean {
  return !f.anulada && f.estado !== 'rechazada' && f.sinDocumentoSii !== true
}

/** El estado en palabras: el archivo marcaba "emitida" lo que el SII rechazó. */
export function estadoEnElLibro(f: Pick<FilaLibroVentas, 'anulada' | 'estado' | 'sinDocumentoSii'>): string {
  if (f.anulada) return 'anulada'
  if (f.estado === 'rechazada') return 'rechazada por el SII, no cuenta'
  if (f.sinDocumentoSii === true) return 'sin documento ante el SII, no cuenta'
  return 'emitida'
}

/** Un monto que suma solo si la fila cuenta: así la suma de la columna es lo que se declara. */
const siCuenta = (f: FilaLibroVentas, monto: number) => (cuentaParaElContador(f) ? monto : 0)

export const COLUMNAS_LIBRO_VENTAS: Columna<FilaLibroVentas>[] = [
  { encabezado: 'Fecha', valor: (f) => f.fecha },
  { encabezado: 'Documento', valor: (f) => nombreEnElLibro(f.tipoDocumento) },
  { encabezado: 'Tipo SII', valor: (f) => tipoAnteElSii(f) },
  { encabezado: 'Folio', valor: (f) => f.folio ?? '' },
  { encabezado: 'N° interno', valor: (f) => f.numero ?? '' },
  { encabezado: 'RUT', valor: (f) => f.rutReceptor ?? '' },
  { encabezado: 'Razón social', valor: (f) => f.razonSocial ?? '' },
  { encabezado: 'Neto', valor: (f) => siCuenta(f, f.neto) },
  { encabezado: 'Exento', valor: (f) => siCuenta(f, f.exento) },
  { encabezado: 'IVA', valor: (f) => siCuenta(f, f.iva) },
  { encabezado: 'Total', valor: (f) => siCuenta(f, f.total) },
  { encabezado: 'Estado', valor: (f) => estadoEnElLibro(f) },
  // El total que dice el papel, también el de lo que no cuenta: para
  // ubicarlo sin que entre en la suma.
  { encabezado: 'Total del documento', valor: (f) => f.total },
]

/** Una fila del resumen del mes: un tipo de documento ante el SII, sumado. */
export interface TotalDelTipo {
  codigo: number
  nombre: string
  cantidad: number
  neto: number
  exento: number
  iva: number
  total: number
}

export interface ResumenDelMes {
  /** Los tipos que tuvieron algo, en el orden en que se declaran. */
  porTipo: TotalDelTipo[]
  total: Omit<TotalDelTipo, 'codigo' | 'nombre'>
  /** Los documentos que van en el libro pero no suman (anulados, rechazados, notas sin SII). */
  queNoCuentan: number
  compras: { cantidad: number; neto: number; iva: number; total: number }
}

const ORDEN_DEL_RESUMEN = [39, 41, 33, 34, 61, 56]

/**
 * LOS TOTALES DEL MES EN LA PANTALLA (revisión del 28-11-2026, #65). Para ver
 * cuánto IVA débito había que bajar el archivo y sumarlo en Excel. Es la misma
 * cuenta que la hoja "Para el contador": por tipo ante el SII, las notas de
 * crédito restan, y lo que no cuenta no suma. Las compras, sin las anuladas.
 */
export function resumenDelMes(ventas: FilaLibroVentas[], compras: FilaLibroCompras[]): ResumenDelMes {
  const validas = ventas.filter(cuentaParaElContador)
  const sumar = (filas: FilaLibroVentas[]) => ({
    cantidad: filas.length,
    neto: filas.reduce((s, f) => s + f.neto, 0),
    exento: filas.reduce((s, f) => s + f.exento, 0),
    iva: filas.reduce((s, f) => s + f.iva, 0),
    total: filas.reduce((s, f) => s + f.total, 0),
  })
  const porTipo = ORDEN_DEL_RESUMEN.map((codigo) => ({
    codigo,
    nombre: TIPO_ANTE_EL_SII[codigo],
    ...sumar(validas.filter((f) => codigoSii(f) === codigo)),
  })).filter((t) => t.cantidad > 0)
  const comprasValidas = compras.filter((c) => !c.anulada)
  return {
    porTipo,
    total: sumar(validas),
    queNoCuentan: ventas.length - validas.length,
    compras: {
      cantidad: comprasValidas.length,
      neto: comprasValidas.reduce((s, c) => s + c.neto, 0),
      iva: comprasValidas.reduce((s, c) => s + c.iva, 0),
      total: comprasValidas.reduce((s, c) => s + c.total, 0),
    },
  }
}

/**
 * EL IVA DEL MES ES DEL NEGOCIO ENTERO (hallazgo J de la revisión del 30-11).
 * Parado en un local, el IVA débito salía solo de ese local y el crédito de
 * todo el negocio (una factura de compra es del RUT), uno al lado del otro, y
 * lo que quedaba a pagar era una resta de dos cosas distintas. El IVA se
 * declara por RUT: el bloque del IVA va siempre con todo el negocio.
 *
 * - 'negocio': ya se mira el negocio entero (todos los locales, o hay uno solo).
 * - 'negocio-desde-un-local': se mira un local, y quien mira puede ver todos:
 *   el IVA se pide aparte para todo el negocio y se dice en una línea.
 * - 'solo-el-local': está atado a un local y el servidor no le da los otros:
 *   el IVA del negocio no se le puede mostrar, y se dice.
 */
export type AlcanceDelIva = 'negocio' | 'negocio-desde-un-local' | 'solo-el-local'

export function alcanceDelIva(
  local: Pick<LocalActivo, 'alcance' | 'puedeElegir' | 'puedeVerTodos' | 'disponibles'> | null,
): AlcanceDelIva {
  if (local === null || local.alcance === 'consolidado' || local.disponibles.length < 2) return 'negocio'
  return local.puedeElegir && local.puedeVerTodos !== false ? 'negocio-desde-un-local' : 'solo-el-local'
}

/** Débito, crédito y lo que queda (débito menos crédito; en negativo, queda a favor). */
export function ivaDelMes(
  ventasDelNegocio: FilaLibroVentas[],
  compras: FilaLibroCompras[],
): { debito: number; credito: number; queda: number; compras: ResumenDelMes['compras'] } {
  const r = resumenDelMes(ventasDelNegocio, compras)
  return { debito: r.total.iva, credito: r.compras.iva, queda: r.total.iva - r.compras.iva, compras: r.compras }
}

/** La línea de lo que queda: a pagar, o a favor para el mes siguiente. */
export function loQueQuedaDelIva(queda: number, clp: (n: number) => string): string {
  return queda >= 0
    ? `Queda a pagar (débito menos crédito): ${clp(queda)}`
    : `El crédito es mayor que el débito: quedan ${clp(-queda)} a favor para el mes siguiente.`
}
