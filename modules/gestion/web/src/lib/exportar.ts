import { fecha as fechaFmt } from './format'

/**
 * Bajar un listado a Excel, sin backend ni librerías: se arma el CSV en el
 * navegador y se dispara la descarga con un Blob.
 *
 * Dos detalles que NO son opcionales para que abra bien en Chile:
 *
 * 1. **Separador `;`**. Con configuración regional chilena, Excel usa la coma
 *    como separador DECIMAL, así que un CSV separado por comas le mete todas
 *    las columnas en una sola celda.
 * 2. **BOM UTF-8** al inicio. Sin el BOM, Excel asume la codificación del
 *    sistema y "Cerveza Cristal" aparece como "Cerveza CristalÂ": se rompen
 *    todos los acentos y las ñ.
 *
 * Los montos van como enteros pelados (sin `$` ni puntos de miles) para que
 * Excel los lea como números y se puedan sumar; formatearlos lindo los
 * convertiría en texto inútil.
 */

const SEPARADOR = ';'
const BOM = '﻿'

/** Un valor de celda ya listo para el CSV. */
export type Celda = string | number | null | undefined

export interface Columna<T> {
  encabezado: string
  valor: (fila: T) => Celda
}

/**
 * NINGÚN TEXTO SE ABRE COMO FÓRMULA (revisión del 28-11-2026, #64 y #93). Un
 * cliente, un producto o un detalle de la bitácora que empieza con "=", "+",
 * "-", "@", un tabulador o un retorno, Excel lo ejecuta como fórmula al abrir
 * el archivo: un nombre como `=HYPERLINK(...)` se volvía un enlace que manda
 * datos afuera. Se le antepone un apóstrofo, que Excel muestra como texto. Los
 * montos van como números y no pasan por acá.
 */
const EMPIEZA_COMO_FORMULA = /^[=+\-@\t\r]/

/** Escapa según RFC 4180: comillas dobladas y entrecomillado si hace falta. */
function escapar(valor: Celda): string {
  if (valor === null || valor === undefined) return ''
  if (typeof valor === 'number') {
    // Coma decimal: es lo que espera Excel en es-CL (los enteros salen igual).
    return String(valor).replace('.', ',')
  }
  const crudo = String(valor)
  const texto = EMPIEZA_COMO_FORMULA.test(crudo) ? `'${crudo}` : crudo
  const necesitaComillas =
    texto.includes(SEPARADOR) ||
    texto.includes('"') ||
    texto.includes('\n') ||
    texto.includes('\r') ||
    texto !== texto.trim()
  return necesitaComillas ? `"${texto.replace(/"/g, '""')}"` : texto
}

/** Arma el contenido del CSV. Separado de la descarga para poder testearlo. */
export function armarCsv<T>(columnas: Columna<T>[], filas: T[]): string {
  const lineas = [
    columnas.map((c) => escapar(c.encabezado)).join(SEPARADOR),
    ...filas.map((f) => columnas.map((c) => escapar(c.valor(f))).join(SEPARADOR)),
  ]
  // CRLF: es lo que espera Excel para cortar filas sin ambigüedad.
  return BOM + lineas.join('\r\n')
}

/**
 * Descarga el listado como `<nombre>-26-07-2026.csv`. La fecha en el nombre
 * evita que se pisen los archivos cuando alguien baja el mismo listado varios
 * días seguidos.
 */
export function descargarCsv<T>(nombre: string, columnas: Columna<T>[], filas: T[]): void {
  const csv = armarCsv(columnas, filas)
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  descargarArchivo(blob, `${nombre}-${fechaFmt(new Date().toISOString())}.csv`)
}

/** Dispara la descarga de un archivo armado en el navegador (un CSV, una planilla). */
export function descargarArchivo(blob: Blob, nombreDelArchivo: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombreDelArchivo
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/**
 * Lee un CSV que armó un Excel chileno y lo devuelve como filas con nombre.
 *
 * Es el reverso exacto de `armarCsv`, y por eso vive acá: si el separador o el
 * escape cambian de un lado, tienen que cambiar del otro.
 *
 * Acepta `;` o `,` como separador: la plantilla que damos usa `;`, pero el
 * comerciante puede llegar con un archivo que le pasó su proveedor. Se elige el
 * que más aparece en el encabezado, que es la heurística que no se equivoca en
 * la práctica.
 *
 * Los encabezados se normalizan sin acentos ni mayúsculas: "Código" y "codigo"
 * son la misma columna, y exigir que coincidan exacto haría fallar la mitad de
 * los archivos por un tilde.
 */
export function leerCsv(texto: string): Array<Record<string, string>> {
  const lineas = leerCsvComoGrilla(texto).filter((celdas) => celdas.some((c) => c.trim() !== ''))
  if (lineas.length < 2) return []

  const encabezados = lineas[0].map(normalizarEncabezado)

  return lineas.slice(1).map((celdas) => {
    const fila: Record<string, string> = {}
    encabezados.forEach((clave, i) => {
      fila[clave] = (celdas[i] ?? '').trim()
    })
    return fila
  })
}

/**
 * El CSV como grilla: una fila por línea DEL ARCHIVO, vacías incluidas.
 *
 * Es lo que necesita quien tiene que decir "fila 12": sin las líneas vacías, el
 * número deja de coincidir con el que el comerciante ve en su Excel. El
 * separador se elige mirando la primera línea con algo escrito, igual que
 * `leerCsv`.
 */
export function leerCsvComoGrilla(texto: string): string[][] {
  const lineas = texto.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n')
  const primera = lineas.find((l) => l.trim() !== '') ?? ''
  const separador = (primera.match(/;/g)?.length ?? 0) >= (primera.match(/,/g)?.length ?? 0) ? ';' : ','
  return lineas.map((linea) => partir(linea, separador).map(sinElApostrofoDeLaFormula))
}

/**
 * El reverso del apóstrofo que `armarCsv` le pone a lo que empieza como
 * fórmula: el teléfono "+56 9 1234 5678" que se exportó vuelve a entrar igual.
 */
function sinElApostrofoDeLaFormula(celda: string): string {
  return celda.startsWith("'") && EMPIEZA_COMO_FORMULA.test(celda.slice(1)) ? celda.slice(1) : celda
}

/** Parte una línea respetando las comillas de RFC 4180. */
function partir(linea: string, separador: string): string[] {
  const celdas: string[] = []
  let actual = ''
  let entreComillas = false
  for (let i = 0; i < linea.length; i++) {
    const char = linea[i]
    if (char === '"') {
      // Dos comillas seguidas adentro de comillas es una comilla literal.
      if (entreComillas && linea[i + 1] === '"') {
        actual += '"'
        i++
      } else {
        entreComillas = !entreComillas
      }
    } else if (char === separador && !entreComillas) {
      celdas.push(actual)
      actual = ''
    } else {
      actual += char
    }
  }
  celdas.push(actual)
  return celdas
}

/** "Código de barras" → "codigodebarras": sin tildes, sin mayúsculas, sin espacios. */
export function normalizarEncabezado(encabezado: string): string {
  return encabezado
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/g, '')
}
