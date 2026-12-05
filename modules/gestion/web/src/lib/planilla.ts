import { leerCsvComoGrilla, normalizarEncabezado } from './exportar'

/**
 * LA PLANILLA DEL COMERCIANTE, VENGA COMO VENGA.
 *
 * La landing promete "subimos tus productos y tus clientes desde tu Excel" y la
 * app solo aceptaba CSV: el comerciante tenía que saber qué es un CSV, abrir su
 * Excel, guardarlo con otro formato y cruzar los dedos con los tildes. Esto lee
 * las dos cosas y entrega lo mismo: una fila por fila con algo escrito, con su
 * número de fila de la hoja, y sus celdas por título de columna.
 *
 * Tres cosas que no son detalle:
 *
 * 1. EL NÚMERO DE FILA ES EL DE LA HOJA. "Fila 12" tiene que ser la fila 12 que
 *    el comerciante ve a la izquierda en su Excel, con el título y las filas
 *    vacías contadas. Si no, busca el error donde no está.
 * 2. LOS TILDES. Excel en Windows guarda "CSV (delimitado por comas)" en
 *    Windows-1252, no en UTF-8: leído a ciegas, "Categoría" llega como
 *    "Categor�a" y la columna no se reconoce. Se prueba UTF-8 estricto y, si no
 *    calza, Windows-1252.
 * 3. LOS NÚMEROS DEL EXCEL VAN CON COMA DECIMAL. Una celda numérica llega como
 *    número (12.5), y el servidor lee el texto a la chilena: el punto es de
 *    miles. Mandar "12.5" cargaba 125. Se escribe "12,5", que se lee igual en
 *    los dos lados.
 *
 * Para leer .xlsx se usa `read-excel-file` (MIT), que se baja recién cuando
 * alguien sube un Excel: el que nunca importa nada no la carga.
 */

/** Una fila con algo escrito. */
export interface FilaDePlanilla {
  /** El número de fila en la hoja, contando el título: la primera fila de datos suele ser la 2. */
  numero: number
  /** Las celdas por título normalizado ("Stock mínimo" → "stockminimo"), siempre como texto. */
  celdas: Record<string, string>
}

export interface PlanillaLeida {
  /** Los títulos de las columnas, normalizados. */
  encabezados: string[]
  filas: FilaDePlanilla[]
}

/** El archivo no se pudo leer. El mensaje es para el comerciante, tal cual. */
export class PlanillaIlegibleError extends Error {
  constructor(mensaje: string) {
    super(mensaje)
    this.name = 'PlanillaIlegibleError'
  }
}

/**
 * Hasta cuánto pesa un archivo que se lee en el navegador. Un catálogo de dos
 * mil productos en .xlsx pesa menos de 200 KB: más de 5 MB es un archivo con
 * fotos u otras hojas, y abrirlo congelaría la pestaña.
 */
export const PESO_MAXIMO_DE_LA_PLANILLA = 5 * 1024 * 1024

/** Lee un .xlsx o un .csv y lo deja como filas con nombre. */
export async function leerPlanilla(archivo: Blob): Promise<PlanillaLeida> {
  if (archivo.size > PESO_MAXIMO_DE_LA_PLANILLA) {
    throw new PlanillaIlegibleError(
      'El archivo pesa más de 5 MB. Guárdalo sin fotos ni otras hojas, o mándanoslo y lo subimos por ti.',
    )
  }
  const contenido = await archivo.arrayBuffer()
  const bytes = new Uint8Array(contenido)
  switch (tipoDeArchivo(bytes)) {
    case 'xlsx':
      return filasDeLaGrilla(await leerHojaXlsx(contenido))
    case 'xls':
      throw new PlanillaIlegibleError(
        'Ese archivo es de un Excel antiguo (.xls). Ábrelo en Excel y guárdalo como .xlsx, o copia tus datos en la plantilla.',
      )
    case 'binario':
      throw new PlanillaIlegibleError('Ese archivo no es una planilla. Sube un Excel (.xlsx) o un CSV.')
    default:
      return filasDeLaGrilla(leerCsvComoGrilla(decodificarTexto(bytes)))
  }
}

/**
 * Qué es el archivo, por lo que dice adentro y no por su nombre: un .xlsx
 * renombrado a .csv (o al revés) es lo más común del mundo.
 */
export function tipoDeArchivo(bytes: Uint8Array): 'xlsx' | 'xls' | 'binario' | 'texto' {
  // Un .xlsx es un .zip: empieza con "PK" y dos bytes fijos.
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return 'xlsx'
  // El .xls viejo es un documento compuesto de Office.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) return 'xls'
  // Un texto no trae bytes nulos; un PDF o una foto sí, casi al principio.
  if (bytes.subarray(0, 4096).includes(0)) return 'binario'
  return 'texto'
}

/**
 * Los bytes de un CSV como texto: UTF-8 si lo es (con o sin BOM), y si no,
 * Windows-1252, que es como lo guarda Excel en Windows.
 */
export function decodificarTexto(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

async function leerHojaXlsx(contenido: ArrayBuffer): Promise<unknown[][]> {
  const { readSheet } = await import('read-excel-file/universal')
  try {
    // La primera hoja, que es donde está la plantilla.
    return (await readSheet(contenido)) as unknown[][]
  } catch {
    throw new PlanillaIlegibleError(
      'No pudimos leer ese Excel. Ábrelo, guárdalo de nuevo como .xlsx y vuelve a subirlo.',
    )
  }
}

/**
 * La grilla (filas y columnas, como vienen) a filas con nombre.
 *
 * El título es la primera fila con algo escrito: hay planillas que traen un par
 * de filas vacías arriba. Las filas sin nada se saltan, pero cuentan para el
 * número. Una columna sin título se ignora, y si un título se repite vale la
 * primera columna.
 */
export function filasDeLaGrilla(grilla: readonly (readonly unknown[])[]): PlanillaLeida {
  const tieneAlgo = (fila: readonly unknown[]) => fila.some((celda) => celdaATexto(celda) !== '')
  const indiceDelTitulo = grilla.findIndex(tieneAlgo)
  if (indiceDelTitulo === -1) return { encabezados: [], filas: [] }

  const encabezados = grilla[indiceDelTitulo].map((celda) => normalizarEncabezado(celdaATexto(celda)))
  const filas: FilaDePlanilla[] = []
  for (let i = indiceDelTitulo + 1; i < grilla.length; i++) {
    const fila = grilla[i]
    if (!tieneAlgo(fila)) continue
    const celdas: Record<string, string> = {}
    encabezados.forEach((clave, j) => {
      if (clave === '' || Object.hasOwn(celdas, clave)) return
      celdas[clave] = celdaATexto(fila[j])
    })
    filas.push({ numero: i + 1, celdas })
  }
  return { encabezados: [...new Set(encabezados.filter((e) => e !== ''))], filas }
}

/**
 * Una celda como texto, como la escribiría el comerciante.
 *
 * Los números con coma decimal (ver arriba, punto 3) y sin el ruido de los
 * decimales de la máquina: 0,1 + 0,2 no es "0,30000000000000004". El sí y el
 * no, en palabras. Las fechas, como se escriben en Chile.
 */
export function celdaATexto(valor: unknown): string {
  if (valor === null || valor === undefined) return ''
  if (typeof valor === 'number') {
    if (!Number.isFinite(valor)) return ''
    const limpio = Number.parseFloat(valor.toPrecision(15))
    return Number.isInteger(limpio) ? String(limpio) : String(limpio).replace('.', ',')
  }
  if (typeof valor === 'boolean') return valor ? 'sí' : 'no'
  if (valor instanceof Date) {
    if (Number.isNaN(valor.getTime())) return ''
    const dos = (n: number) => String(n).padStart(2, '0')
    return `${dos(valor.getUTCDate())}-${dos(valor.getUTCMonth() + 1)}-${valor.getUTCFullYear()}`
  }
  return String(valor).trim()
}
