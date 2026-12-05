import { conMiles } from './format'

/**
 * LOS NÚMEROS COMO SE ESCRIBEN EN CHILE: la coma separa los decimales y el
 * punto, los miles.
 *
 * Los campos `type="number"` del navegador leen al revés. En Vender, "0,5" de
 * pan quedaba en 105 kg y salió una boleta por $2.521.200; en Stock, recontar
 * 3,5 kg dejaba 35. Y en la plata, "1.500" era uno coma cinco: un precio de
 * $1.500 entraba a $2, una promo "paga 2.000" quedaba en $2 y un precio de
 * compra "1.000" dejaba el costo en $1.
 *
 * Acá se lee lo que la persona escribió. Los campos (`CampoCantidad` y
 * `CampoPesos`, en components/ui) muestran el texto tal cual se escribe y
 * entregan hacia afuera un número que `Number()` entiende, así que el resto
 * del sistema no cambia.
 */

/** Solo lo que puede ser parte de un número escrito a mano: dígitos, punto y coma. */
export function soloCifras(texto: string): string {
  return texto.replace(/[^\d.,]/g, '')
}

const ENTERO = /^\d+$/
/** Un solo separador: "0,5", "1.5", ",5", "5," (a medio escribir). */
const UN_SEPARADOR = /^(\d*)([.,])(\d*)$/
/** Miles con punto y, si hay, decimales con coma: "1.250", "1.250,5", "12.500.000". */
const MILES_CON_PUNTO = /^\d{1,3}(?:\.\d{3})+(?:,\d*)?$/
/** Lo mismo al revés, como viene de una planilla en inglés: "1,250.5". */
const MILES_CON_COMA = /^\d{1,3}(?:,\d{3})+(?:\.\d*)?$/
/** Lo que queda antes del punto en "1.500" cuando el punto son los miles. */
const MILES_HASTA_TRES = /^[1-9]\d{0,2}$/

/**
 * UNA CANTIDAD ESCRITA A MANO: "0,5", "0.5", "1.250,5", "3".
 *
 * La coma siempre es decimal. El punto solo también, porque la balanza y el
 * teclado del celular lo ponen así: "1.5" kg es kilo y medio. La excepción es
 * lo que se cuenta de a uno (`porUnidad`): ahí "1.500" son mil quinientas
 * unidades, como se escribe en Chile, porque media unidad de algo que no se
 * pesa no la escribe nadie a propósito.
 *
 * `null` cuando está vacío o no se entiende ("1,2,3", ".", "-2"). Nunca adivina:
 * un número mal leído en el stock no se nota hasta el próximo conteo. Las
 * cantidades escritas a mano no son negativas; lo que baja stock tiene su
 * propio botón.
 */
export function leerCantidad(texto: string, opciones: { porUnidad?: boolean } = {}): number | null {
  const t = texto.replace(/\s/g, '')
  if (t === '') return null
  if (ENTERO.test(t)) return Number(t)

  const uno = UN_SEPARADOR.exec(t)
  if (uno !== null) {
    const [, antes, separador, despues] = uno
    if (antes === '' && despues === '') return null
    if (opciones.porUnidad && separador === '.' && MILES_HASTA_TRES.test(antes) && despues.length === 3) {
      return Number(antes + despues)
    }
    return Number(`${antes === '' ? '0' : antes}.${despues === '' ? '0' : despues}`)
  }

  if (MILES_CON_PUNTO.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'))
  if (MILES_CON_COMA.test(t)) return Number(t.replace(/,/g, ''))
  return null
}

/**
 * Una cantidad para dejarla escrita en el campo: con coma y sin puntos de
 * miles ("1250,5"), para que al volver a leerla no haya dudas de qué punto es
 * cuál. Hasta tres decimales, que es lo que guarda la base.
 */
export function cantidadParaEscribir(valor: string | number): string {
  if (typeof valor === 'string' && valor.trim() === '') return ''
  const n = Number(valor)
  if (!Number.isFinite(n)) return String(valor)
  return n.toLocaleString('es-CL', { maximumFractionDigits: 3, useGrouping: false })
}

/**
 * LOS MILES ESCRITOS CON COMA, al modo inglés: "1.500" escrito "1,500". Solo
 * eso: grupos EXACTOS de tres y sin cero adelante, porque "0,417" no son
 * cuatrocientos diecisiete y "1234,567" tampoco es un millón.
 */
const PESOS_MILES_CON_COMA = /^[1-9]\d{0,2}(?:,\d{3})+$/
/**
 * Los decimales de una factura: la coma y TODO lo que venga detrás. El proveedor
 * escribe el neto con dos decimales ("1.234,56") y a veces con tres o cuatro
 * ("1234,568" el kilo), y eso son pesos con fracción, no un millón y medio.
 */
const DECIMALES = /,(\d+)$/
/** Lo mismo mientras se escribe: la coma recién puesta todavía no tiene dígitos. */
const DECIMALES_A_MEDIAS = /,(\d*)$/

/**
 * PLATA ESCRITA A MANO, EN PESOS ENTEROS: "1.500", "$ 1.500", "1500", "1,500".
 *
 * El punto siempre son los miles. La coma es decimal, como viene el precio neto
 * de una factura ("1.234,56" y también "1234,568"), y se redondea al peso
 * porque el peso no tiene centavos; la excepción es la coma de los miles al
 * modo inglés ("1,500"), que se reconoce por sus grupos exactos de tres.
 * `null` si está vacío, si es negativo o si trae algo que no es un número.
 */
export function leerPesos(texto: string): number | null {
  const t = texto.replace(/[\s$]/g, '')
  if (t === '' || !/^[\d.,]+$/.test(t)) return null
  const decimales = PESOS_MILES_CON_COMA.test(t) ? null : DECIMALES.exec(t)
  const entero = (decimales === null ? t : t.slice(0, decimales.index)).replace(/[.,]/g, '')
  if (entero === '' && decimales === null) return null
  return Math.round(Number(`${entero === '' ? '0' : entero}.${decimales?.[1] ?? '0'}`))
}

/** Lo que entrega un campo de plata: los pesos en dígitos ("1500"), o vacío. */
export function digitosDePesos(texto: string): string {
  const n = leerPesos(texto)
  return n === null ? '' : String(n)
}

/** Lo que entrega un campo de cantidad: el número como lo entiende `Number()` ("0.5"), o vacío. */
export function valorDeCantidad(texto: string, opciones: { porUnidad?: boolean } = {}): string {
  const n = leerCantidad(texto, opciones)
  return n === null ? '' : String(n)
}

/**
 * LO QUE PASA CON CADA TECLA. `texto` es lo que queda a la vista y `valor` lo
 * que el campo le entrega a la pantalla. Vive acá y no en el componente para
 * poder probar la tecleada entera, que es donde estaba el error.
 */
export interface Tecleado {
  texto: string
  valor: string
}

export function teclearCantidad(escrito: string, opciones: { porUnidad?: boolean } = {}): Tecleado {
  const texto = soloCifras(escrito)
  return { texto, valor: valorDeCantidad(texto, opciones) }
}

export function teclearPesos(escrito: string): Tecleado {
  const texto = pesosMientrasSeEscriben(escrito)
  return { texto, valor: digitosDePesos(texto) }
}

/**
 * La plata MIENTRAS SE ESCRIBE: con los puntos de miles puestos y, si se está
 * escribiendo una coma de centavos, con la coma a la vista. Antes la coma se
 * borraba al tipearla y lo que venía detrás se pegaba a los pesos: "1.500,5"
 * terminaba en $15.005.
 */
export function pesosMientrasSeEscriben(texto: string): string {
  const limpio = soloCifras(texto)
  // "1,500" son mil quinientos: la coma de los miles se cambia por el punto.
  if (PESOS_MILES_CON_COMA.test(limpio)) return conMiles(limpio)
  const decimales = DECIMALES_A_MEDIAS.exec(limpio)
  if (decimales === null) return conMiles(limpio)
  return `${conMiles(limpio.slice(0, decimales.index))},${decimales[1]}`
}

/** Los pesos para dejarlos escritos en el campo: "1.500". Un costo con decimales se muestra redondeado. */
export function pesosParaEscribir(valor: string | number): string {
  if (typeof valor === 'string' && valor.trim() === '') return ''
  const n = Number(valor)
  if (!Number.isFinite(n)) return pesosMientrasSeEscriben(String(valor))
  return conMiles(String(Math.round(n)))
}
