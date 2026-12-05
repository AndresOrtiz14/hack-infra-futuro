/**
 * LAS PLANILLAS GRATIS, CELDA POR CELDA (24-11-2026): lo que trae por dentro
 * cada Excel de /herramientas.
 *
 * Esto NO lo baja el navegador: lo usa `vite.config.ts` para escribir los
 * archivos en `dist/herramientas/` al construir (y para servirlos en
 * desarrollo), y lo leen las pruebas. Por eso no importa `write-excel-file`:
 * devuelve las hojas en el formato que esa librería recibe, y el que la llama
 * las escribe.
 *
 * LAS REGLAS DE LAS PLANILLAS, para que sirvan solas, sin registrarse:
 * - Se escribe solo en las celdas amarillas. Lo demás se calcula con
 *   fórmulas de las comunes (SUM, SUMIF, IF, VLOOKUP), que andan igual en
 *   Excel, Google Sheets, Numbers y LibreOffice.
 * - LA FÓRMULA VA SIN EL "=" ADELANTE. `write-excel-file` la escribe tal cual
 *   en el archivo, y el formato no lo admite: con "=" Numbers la deja vacía
 *   (se probó el 24-11-2026, aunque el ejemplo de la librería lo lleva).
 * - Los renglones vacíos no muestran ceros: cada fórmula pregunta primero si
 *   hay algo que calcular.
 * - Los códigos de barras van como texto, para que Excel no los muestre como
 *   7,80123E+12 ni les coma un cero.
 * - La plata, en pesos y sin decimales ("$20.000" en un computador en
 *   español de Chile).
 */

import {
  LINEAS_PARA_IMPRIMIR,
  PLANILLAS_GRATIS,
  RENGLONES_DE_CLIENTES,
  RENGLONES_DE_FIADOS,
  RENGLONES_DE_MOVIMIENTOS,
  RENGLONES_DE_PRODUCTOS,
  type CodigoDePlanilla,
} from './planillas.ts'

// ---------------------------------------------------------------------------
// Lo que recibe write-excel-file
// ---------------------------------------------------------------------------

export interface CeldaConDatos {
  value?: string | number | Date
  type?: StringConstructor | NumberConstructor | DateConstructor | 'Formula'
  format?: string
  fontWeight?: 'bold'
  fontStyle?: 'italic'
  fontSize?: number
  textColor?: string
  backgroundColor?: string
  align?: 'left' | 'center' | 'right'
  alignVertical?: 'top' | 'center' | 'bottom'
  wrap?: boolean
  height?: number
  columnSpan?: number
  borderStyle?: 'thin' | 'medium'
  borderColor?: string
  bottomBorderStyle?: 'thin' | 'medium'
  bottomBorderColor?: string
}
export type Celda = CeldaConDatos | null

export interface FormatoCondicional {
  cellRange: { from: { row: number; column: number }; to: { row: number; column: number } }
  condition: { operator: '<' | '>'; value: number } | { formula: string }
  style: { textColor?: string; fontWeight?: 'bold' }
}

export interface HojaDeExcel {
  sheet: string
  data: Celda[][]
  columns: { width: number }[]
  stickyRowsCount?: number
  orientation?: 'landscape'
  showGridLines?: boolean
  conditionalFormatting?: FormatoCondicional[]
}

/** Las opciones de todo el archivo: la letra de Excel, en el tamaño de siempre. */
export const OPCIONES_DEL_LIBRO = { fontFamily: 'Calibri', fontSize: 11 } as const

// ---------------------------------------------------------------------------
// Los estilos
// ---------------------------------------------------------------------------

/** Lo que se escribe a mano. El mismo amarillo en las tres planillas. */
export const AMARILLO = '#FFF4C2'
const AZUL_HIGESTIO = '#0058C2'
const GRIS = '#5F6670'
const FONDO_DEL_TITULO = '#EEF3FB'
const ROJO = '#B42318'
const BORDE = '#9AA3AE'

/** Pesos chilenos, sin decimales. Se ve "$20.000" en un computador en español. */
export const FORMATO_PLATA = '"$"#,##0'
const FORMATO_PORCENTAJE = '0%'
const FORMATO_FECHA = 'dd-mm-yyyy'
/** Texto: lo que se escriba ahí no se convierte en número (los códigos de barras). */
const FORMATO_TEXTO = '@'

const titulo = (texto: string, columnas: number): Celda => ({
  value: texto,
  fontWeight: 'bold',
  fontSize: 16,
  textColor: AZUL_HIGESTIO,
  columnSpan: columnas,
  height: 28,
  alignVertical: 'center',
})
const indicacion = (texto: string, columnas: number, alto = 30): Celda => ({
  value: texto,
  textColor: GRIS,
  wrap: true,
  columnSpan: columnas,
  height: alto,
  alignVertical: 'top',
})
const firma = (columnas: number): Celda => ({
  value: 'Planilla gratis de HiGestio (higestio.com/herramientas). Es tuya: cópiala, cámbiala y compártela.',
  fontStyle: 'italic',
  fontSize: 9,
  textColor: GRIS,
  columnSpan: columnas,
})
const seccion = (texto: string, columnas: number): Celda => ({
  value: texto,
  fontWeight: 'bold',
  backgroundColor: FONDO_DEL_TITULO,
  columnSpan: columnas,
  height: 20,
  alignVertical: 'center',
})
const encabezado = (texto: string): Celda => ({
  value: texto,
  fontWeight: 'bold',
  wrap: true,
  alignVertical: 'center',
  bottomBorderStyle: 'medium',
  bottomBorderColor: AZUL_HIGESTIO,
})
const etiqueta = (texto: string, negrita = false): Celda => ({ value: texto, ...(negrita ? { fontWeight: 'bold' as const } : {}) })
const nota = (texto: string, columnas = 1): Celda => ({ value: texto, textColor: GRIS, fontStyle: 'italic', columnSpan: columnas })

/**
 * El tipo de una celda vacía sale de su formato: la librería no deja poner
 * formato de plata o de fecha en una celda de texto.
 */
function tipoDelFormato(formato?: string): CeldaConDatos['type'] {
  if (formato === FORMATO_FECHA) return Date
  if (formato === undefined || formato === FORMATO_TEXTO) return String
  return Number
}

/** Una celda para escribir: amarilla y vacía, o con un ejemplo. */
function anotar(formato?: string, ejemplo?: string | number | Date, extra: CeldaConDatos = {}): Celda {
  const tipo = ejemplo instanceof Date ? Date : typeof ejemplo === 'number' ? Number : ejemplo === undefined ? tipoDelFormato(formato) : String
  return {
    ...(ejemplo !== undefined ? { value: ejemplo } : {}),
    type: tipo,
    backgroundColor: AMARILLO,
    ...(formato !== undefined ? { format: formato } : {}),
    ...extra,
  }
}

/** Una fórmula. Sin "=" adelante: ver arriba. */
function formula(expresion: string, formato?: string, extra: CeldaConDatos = {}): Celda {
  if (expresion.startsWith('=')) throw new Error(`La fórmula va sin "=": ${expresion}`)
  return { value: expresion, type: 'Formula', ...(formato !== undefined ? { format: formato } : {}), ...extra }
}

const plata = (monto: number, extra: CeldaConDatos = {}): Celda => ({ value: monto, type: Number, format: FORMATO_PLATA, ...extra })

/** La letra de una columna: 1 es A, 27 es AA. */
export function letra(columna: number): string {
  let resto = columna
  let texto = ''
  while (resto > 0) {
    const cifra = (resto - 1) % 26
    texto = String.fromCharCode(65 + cifra) + texto
    resto = Math.floor((resto - 1) / 26)
  }
  return texto
}

/** Una hoja que se arma de arriba hacia abajo y sabe en qué renglón quedó cada cosa. */
class Hoja {
  readonly filas: Celda[][] = []
  /** El renglón (desde 1) de cada cosa con nombre, para que las fórmulas no se descalcen. */
  private readonly renglones = new Map<string, number>()

  agregar(celdas: Celda[], nombre?: string): number {
    this.filas.push(celdas)
    const numero = this.filas.length
    if (nombre !== undefined) {
      if (this.renglones.has(nombre)) throw new Error(`"${nombre}" ya tiene renglón`)
      this.renglones.set(nombre, numero)
    }
    return numero
  }

  vacia(alto?: number): void {
    this.agregar(alto === undefined ? [] : [{ height: alto }])
  }

  /** El número del renglón de una cosa ya agregada. */
  renglon(nombre: string): number {
    const numero = this.renglones.get(nombre)
    if (numero === undefined) throw new Error(`No hay renglón "${nombre}" todavía`)
    return numero
  }

  /** La celda de una cosa en una columna: `celda('fondo', 2)` es B8. */
  celda(nombre: string, columna: number): string {
    return `${letra(columna)}${this.renglon(nombre)}`
  }

  /** El siguiente renglón que se va a agregar. */
  get siguiente(): number {
    return this.filas.length + 1
  }
}

// ---------------------------------------------------------------------------
// 1. EL CUADRE DE CAJA DIARIO
// ---------------------------------------------------------------------------

/**
 * LOS BILLETES Y LAS MONEDAS QUE CIRCULAN EN CHILE. Las monedas de $1 y $5
 * se dejaron de hacer y el vuelto se redondea a $10 desde 2017.
 */
export const BILLETES_Y_MONEDAS = [20000, 10000, 5000, 2000, 1000, 500, 100, 50, 10] as const

function cuadreDelDia(): HojaDeExcel {
  const h = new Hoja()
  const ANCHO = 4
  h.agregar([titulo('Cuadre de caja del día', ANCHO)])
  h.agregar([indicacion('Escribe solo en las celdas amarillas: lo demás se calcula solo. Si algo no te pasó hoy, déjalo vacío.', ANCHO, 18)])
  h.agregar([etiqueta('Fecha', true), anotar(FORMATO_FECHA, undefined, { type: Date, align: 'left' })], 'fecha')
  h.agregar([etiqueta('Quién cierra', true), anotar(undefined, undefined, { columnSpan: 2 })])
  h.vacia(8)

  h.agregar([seccion('1. Lo que debería haber en el cajón', ANCHO)])
  // Los renglones donde se escribe a mano, un poco más altos: la hoja se imprime.
  const aMano = (formato?: string) => anotar(formato, undefined, { height: 18, alignVertical: 'center' })
  h.agregar([etiqueta('Fondo con que abriste'), aMano(FORMATO_PLATA), nota('El sencillo con que partiste el día.', 2)], 'fondo')
  h.agregar([etiqueta('Ventas en efectivo'), aMano(FORMATO_PLATA), nota('Lo que vendiste al contado.', 2)], 'ventas')
  h.agregar([etiqueta('Otras entradas de efectivo'), aMano(FORMATO_PLATA), nota('Abonos de fiado, sencillo que pusiste.', 2)], 'entradas')
  h.agregar([etiqueta('Salidas de efectivo'), aMano(FORMATO_PLATA), nota('Proveedores, gastos y retiros del cajón.', 2)], 'salidas')
  const esperado = `${h.celda('fondo', 2)}+${h.celda('ventas', 2)}+${h.celda('entradas', 2)}-${h.celda('salidas', 2)}`
  h.agregar([etiqueta('Efectivo esperado', true), formula(`IF(COUNT(B${h.renglon('fondo')}:B${h.renglon('salidas')})=0,"",${esperado})`, FORMATO_PLATA, { fontWeight: 'bold' })], 'esperado')
  h.vacia(8)

  h.agregar([seccion('2. Lo que contaste en el cajón', ANCHO)])
  h.agregar([encabezado('Billete o moneda'), encabezado('Cantidad'), encabezado('Total')])
  const primeraDenominacion = h.siguiente
  for (const valor of BILLETES_Y_MONEDAS) {
    const fila = h.siguiente
    h.agregar([plata(valor, { align: 'left' }), aMano('#,##0'), formula(`IF(B${fila}="","",A${fila}*B${fila})`, FORMATO_PLATA)])
  }
  const ultimaDenominacion = h.siguiente - 1
  h.agregar(
    [
      etiqueta('Efectivo contado', true),
      null,
      formula(`IF(COUNT(B${primeraDenominacion}:B${ultimaDenominacion})=0,"",SUM(C${primeraDenominacion}:C${ultimaDenominacion}))`, FORMATO_PLATA, { fontWeight: 'bold' }),
    ],
    'contado',
  )
  h.vacia(8)

  h.agregar([seccion('3. El cuadre', ANCHO)])
  const contado = h.celda('contado', 3)
  const esperadoCelda = h.celda('esperado', 2)
  h.agregar([etiqueta('Diferencia'), formula(`IF(OR(${esperadoCelda}="",${contado}=""),"",${contado}-${esperadoCelda})`, FORMATO_PLATA), nota('Negativa es plata que falta.', 2)], 'diferencia')
  const diferencia = h.celda('diferencia', 2)
  h.agregar(
    [etiqueta('Resultado', true), formula(`IF(${diferencia}="","",IF(${diferencia}=0,"Cuadró",IF(${diferencia}<0,"Faltó","Sobró")))`, undefined, { fontWeight: 'bold' })],
    'resultado',
  )
  h.vacia(8)

  h.agregar([seccion('4. Tarjetas y transferencias', ANCHO)])
  h.agregar([encabezado(''), encabezado('Según tus ventas'), encabezado('Según la máquina o el banco'), encabezado('Diferencia')], 'encabezado-tarjetas')
  for (const [nombre, que] of [
    ['tarjetas', 'Tarjetas de débito y crédito'],
    ['transferencias', 'Transferencias'],
  ] as const) {
    const fila = h.siguiente
    h.agregar([etiqueta(que), anotar(FORMATO_PLATA), anotar(FORMATO_PLATA), formula(`IF(OR(B${fila}="",C${fila}=""),"",C${fila}-B${fila})`, FORMATO_PLATA)], nombre)
  }
  h.agregar([nota('La máquina: el total del comprobante de cierre. El banco: lo que llegó a tu cuenta hoy.', ANCHO)])
  h.vacia(8)

  h.agregar([seccion('5. Para mañana', ANCHO)])
  h.agregar([etiqueta('Dejas en el cajón para mañana'), anotar(FORMATO_PLATA), nota('Es el fondo con que abres mañana.', 2)], 'dejas')
  const dejas = h.celda('dejas', 2)
  h.agregar([etiqueta('Retiras del cajón'), formula(`IF(OR(${dejas}="",${contado}=""),"",${contado}-${dejas})`, FORMATO_PLATA), nota('Lo que va al banco o a la casa.', 2)], 'retiras')
  h.vacia(8)
  h.agregar([{ ...etiqueta('Observaciones', true), alignVertical: 'top' }, anotar(undefined, undefined, { columnSpan: 3, height: 44, wrap: true, alignVertical: 'top' })])
  h.vacia(8)
  h.agregar([firma(ANCHO)])

  return {
    sheet: PLANILLAS_GRATIS['cuadre-de-caja'].hojas[0],
    data: h.filas,
    // A4 vertical: entra en una hoja al imprimirla.
    columns: [{ width: 30 }, { width: 15 }, { width: 15 }, { width: 15 }],
    showGridLines: false,
    conditionalFormatting: [
      negativoEnRojo(h.renglon('diferencia'), 2, h.renglon('diferencia'), 2),
      { cellRange: rango(h.renglon('resultado'), 2, h.renglon('resultado'), 2), condition: { formula: `$B$${h.renglon('resultado')}="Faltó"` }, style: { textColor: ROJO } },
      negativoEnRojo(h.renglon('tarjetas'), 4, h.renglon('transferencias'), 4),
    ],
  }
}

function rango(desdeFila: number, desdeColumna: number, hastaFila: number, hastaColumna: number): FormatoCondicional['cellRange'] {
  return { from: { row: desdeFila, column: desdeColumna }, to: { row: hastaFila, column: hastaColumna } }
}

function negativoEnRojo(desdeFila: number, desdeColumna: number, hastaFila: number, hastaColumna: number): FormatoCondicional {
  return { cellRange: rango(desdeFila, desdeColumna, hastaFila, hastaColumna), condition: { operator: '<', value: 0 }, style: { textColor: ROJO, fontWeight: 'bold' } }
}

/** Los días de un mes, a lo más. */
const DIAS_DEL_MES = 31

function cuadreDelMes(): HojaDeExcel {
  const h = new Hoja()
  const columnas = [
    'Día',
    'Fondo',
    'Ventas en efectivo',
    'Otras entradas',
    'Salidas',
    'Efectivo esperado',
    'Efectivo contado',
    'Diferencia',
    'Tarjetas',
    'Transferencias',
    'Vendiste en total',
    'Quién cerró',
  ]
  const ANCHO = columnas.length
  h.agregar([titulo('Cuadre de caja del mes', ANCHO)])
  h.agregar([indicacion('Un renglón por día, con los números del cuadre de ese día. Lo amarillo lo escribes tú; el esperado, la diferencia y lo que vendiste se calculan solos.', ANCHO, 18)])
  h.agregar([etiqueta('Mes', true), anotar(undefined, undefined, { columnSpan: 2 })])
  h.vacia(8)
  h.agregar(columnas.map(encabezado), 'encabezado')
  const primera = h.siguiente
  for (let dia = 1; dia <= DIAS_DEL_MES; dia++) {
    const f = h.siguiente
    h.agregar([
      { value: dia, type: Number, align: 'center' },
      anotar(FORMATO_PLATA),
      anotar(FORMATO_PLATA),
      anotar(FORMATO_PLATA),
      anotar(FORMATO_PLATA),
      formula(`IF(COUNT(B${f}:E${f})=0,"",SUM(B${f}:D${f})-SUM(E${f}))`, FORMATO_PLATA),
      anotar(FORMATO_PLATA),
      formula(`IF(OR(F${f}="",G${f}=""),"",G${f}-F${f})`, FORMATO_PLATA),
      anotar(FORMATO_PLATA),
      anotar(FORMATO_PLATA),
      formula(`IF(COUNT(C${f},I${f},J${f})=0,"",SUM(C${f},I${f},J${f}))`, FORMATO_PLATA),
      anotar(),
    ])
  }
  const ultima = h.siguiente - 1
  const total = (columna: number): Celda => formula(`SUM(${letra(columna)}${primera}:${letra(columna)}${ultima})`, FORMATO_PLATA, { fontWeight: 'bold' })
  h.agregar([etiqueta('Total', true), null, total(3), total(4), total(5), null, null, total(8), total(9), total(10), total(11), null], 'total')
  h.vacia(8)
  h.agregar([firma(ANCHO)])
  return {
    sheet: PLANILLAS_GRATIS['cuadre-de-caja'].hojas[1],
    data: h.filas,
    columns: [{ width: 6 }, ...Array.from({ length: 10 }, () => ({ width: 13 })), { width: 16 }],
    stickyRowsCount: h.renglon('encabezado'),
    orientation: 'landscape',
    conditionalFormatting: [negativoEnRojo(primera, 8, h.renglon('total'), 8)],
  }
}

// ---------------------------------------------------------------------------
// 2. EL INVENTARIO DEL NEGOCIO
// ---------------------------------------------------------------------------

/** Los productos de ejemplo: se ven llenos para que se entienda, y se borran. */
const PRODUCTOS_DE_EJEMPLO = [
  { codigo: '7801234567890', producto: 'Bebida cola 1,5 L', categoria: 'Bebidas', unidad: 'un', costo: 1150, precio: 1800, inicial: 24, minimo: 12 },
  { codigo: '7809876543210', producto: 'Arroz grado 2, 1 kg', categoria: 'Abarrotes', unidad: 'un', costo: 1050, precio: 1490, inicial: 30, minimo: 10 },
  { codigo: 'P001', producto: 'Pan amasado', categoria: 'Panadería', unidad: 'kg', costo: 1600, precio: 2500, inicial: 10, minimo: 5 },
  // Este queda bajo su mínimo, para que se vea cómo marca lo que hay que reponer.
  { codigo: '7804444444444', producto: 'Azúcar 1 kg', categoria: 'Abarrotes', unidad: 'un', costo: 990, precio: 1390, inicial: 3, minimo: 6 },
] as const

/** Las entradas y salidas de ejemplo, de esos mismos productos. */
const MOVIMIENTOS_DE_EJEMPLO = [
  { dia: 1, codigo: '7801234567890', entra: 12, sale: undefined, motivo: 'Compra', nota: 'Factura del proveedor de bebidas' },
  { dia: 1, codigo: '7801234567890', entra: undefined, sale: 20, motivo: 'Venta', nota: 'Lo vendido en el día' },
  { dia: 2, codigo: 'P001', entra: undefined, sale: 1.5, motivo: 'Merma', nota: 'Quedó duro del día anterior' },
] as const

/** Una fecha de ejemplo, al mediodía para que ningún huso horario la mueva de día. */
const fechaDeEjemplo = (dia: number) => new Date(Date.UTC(2026, 11, dia, 12))

const HOJA_PRODUCTOS = PLANILLAS_GRATIS.inventario.hojas[0]
const HOJA_MOVIMIENTOS = PLANILLAS_GRATIS.inventario.hojas[1]

/** Una hoja nombrada dentro de una fórmula. Con comillas, por si lleva espacios. */
const enHoja = (hoja: string) => `'${hoja}'!`

function productos(): HojaDeExcel {
  const h = new Hoja()
  const columnas = [
    'Código',
    'Producto',
    'Categoría',
    'Unidad',
    'Costo',
    'Precio de venta',
    'Margen',
    'Stock inicial',
    'Entradas',
    'Salidas',
    'Stock actual',
    'Stock mínimo',
    'Reponer',
    'Plata en el estante',
  ]
  const ANCHO = columnas.length
  h.agregar([titulo('Inventario del negocio', ANCHO)])
  h.agregar([
    indicacion(
      'Un producto por renglón, con su código (el de barras, o uno que inventes, como P001). Escribe en las columnas amarillas; las entradas y salidas se anotan en la hoja Movimientos, y el stock actual, lo que hay que reponer y la plata en el estante se calculan solos. Borra los cuatro de ejemplo.',
      ANCHO,
      32,
    ),
  ])
  const primera = 6
  const ultima = primera + RENGLONES_DE_PRODUCTOS - 1
  h.agregar([
    etiqueta('Plata en el estante, al costo', true),
    null,
    formula(`SUM(N${primera}:N${ultima})`, FORMATO_PLATA, { fontWeight: 'bold' }),
    null,
    etiqueta('Para reponer', true),
    null,
    formula(`COUNTIF(M${primera}:M${ultima},"Reponer")`, '#,##0', { fontWeight: 'bold' }),
  ])
  h.vacia(8)
  h.agregar(columnas.map(encabezado), 'encabezado')
  if (h.siguiente !== primera) throw new Error('El inventario quedó descalzado')
  const mov = enHoja(HOJA_MOVIMIENTOS)
  for (let i = 0; i < RENGLONES_DE_PRODUCTOS; i++) {
    const f = h.siguiente
    const ejemplo = PRODUCTOS_DE_EJEMPLO[i]
    h.agregar([
      anotar(FORMATO_TEXTO, ejemplo?.codigo),
      anotar(undefined, ejemplo?.producto),
      anotar(undefined, ejemplo?.categoria),
      anotar(undefined, ejemplo?.unidad),
      anotar(FORMATO_PLATA, ejemplo?.costo),
      anotar(FORMATO_PLATA, ejemplo?.precio),
      formula(`IF(OR(E${f}="",F${f}="",F${f}=0),"",(F${f}-E${f})/F${f})`, FORMATO_PORCENTAJE),
      anotar(undefined, ejemplo?.inicial),
      formula(`IF(A${f}="","",SUMIF(${mov}$B:$B,A${f},${mov}$D:$D))`),
      formula(`IF(A${f}="","",SUMIF(${mov}$B:$B,A${f},${mov}$E:$E))`),
      formula(`IF(B${f}="","",SUM(H${f},I${f})-SUM(J${f}))`, undefined, { fontWeight: 'bold' }),
      anotar(undefined, ejemplo?.minimo),
      formula(`IF(OR(B${f}="",L${f}=""),"",IF(K${f}<=L${f},"Reponer",""))`, undefined, { textColor: ROJO, fontWeight: 'bold' }),
      formula(`IF(OR(E${f}="",K${f}=""),"",E${f}*K${f})`, FORMATO_PLATA),
    ])
  }
  h.vacia(8)
  h.agregar([firma(ANCHO)])
  return {
    sheet: HOJA_PRODUCTOS,
    data: h.filas,
    columns: [14, 30, 15, 8, 11, 11, 9, 10, 10, 10, 11, 10, 10, 14].map((width) => ({ width })),
    stickyRowsCount: h.renglon('encabezado'),
    orientation: 'landscape',
    conditionalFormatting: [negativoEnRojo(primera, 11, ultima, 11)],
  }
}

function movimientosDelInventario(): HojaDeExcel {
  const h = new Hoja()
  const columnas = ['Fecha', 'Código', 'Producto', 'Entra', 'Sale', 'Motivo', 'Nota']
  const ANCHO = columnas.length
  h.agregar([titulo('Entradas y salidas', ANCHO)])
  h.agregar([
    indicacion(
      'Un renglón por movimiento, con el mismo código que en Productos. Lo que llega del proveedor va en Entra; lo que vendes, se echa a perder o regalas, en Sale. Si al contar el estante hay diferencia, anótala acá como Ajuste. Borra los de ejemplo.',
      ANCHO,
      32,
    ),
  ])
  h.vacia(8)
  h.agregar(columnas.map(encabezado), 'encabezado')
  const prod = enHoja(HOJA_PRODUCTOS)
  for (let i = 0; i < RENGLONES_DE_MOVIMIENTOS; i++) {
    const f = h.siguiente
    const ejemplo = MOVIMIENTOS_DE_EJEMPLO[i]
    h.agregar([
      anotar(FORMATO_FECHA, ejemplo ? fechaDeEjemplo(ejemplo.dia) : undefined, { type: Date }),
      anotar(FORMATO_TEXTO, ejemplo?.codigo),
      formula(`IF(B${f}="","",IFERROR(VLOOKUP(B${f},${prod}$A:$B,2,FALSE),"No está en Productos"))`),
      anotar(undefined, ejemplo?.entra),
      anotar(undefined, ejemplo?.sale),
      anotar(undefined, ejemplo?.motivo),
      anotar(undefined, ejemplo?.nota),
    ])
  }
  return {
    sheet: HOJA_MOVIMIENTOS,
    data: h.filas,
    columns: [12, 15, 30, 9, 9, 12, 34].map((width) => ({ width })),
    stickyRowsCount: h.renglon('encabezado'),
  }
}

function conteo(): HojaDeExcel {
  const h = new Hoja()
  const columnas = ['Código', 'Producto', 'Según la planilla', 'Contaste', 'Diferencia', 'Diferencia en plata']
  const ANCHO = columnas.length
  h.agregar([titulo('Conteo del inventario', ANCHO)])
  h.agregar([
    indicacion(
      'Los productos salen solos de la hoja Productos. Recorre el local, anota en Contaste lo que hay de verdad y mira la diferencia. Después anota cada diferencia en Movimientos como Ajuste: así la planilla vuelve a decir lo que hay en el estante.',
      ANCHO,
      32,
    ),
  ])
  const primera = 6
  const ultima = primera + RENGLONES_DE_PRODUCTOS - 1
  h.agregar([etiqueta('Diferencia en plata, al costo', true), null, null, null, null, formula(`SUM(F${primera}:F${ultima})`, FORMATO_PLATA, { fontWeight: 'bold' })], 'total')
  h.vacia(8)
  h.agregar(columnas.map(encabezado), 'encabezado')
  if (h.siguiente !== primera) throw new Error('El conteo quedó descalzado')
  const prod = enHoja(HOJA_PRODUCTOS)
  for (let i = 0; i < RENGLONES_DE_PRODUCTOS; i++) {
    // El mismo renglón de Productos: el producto de la fila 6 se cuenta en la fila 6.
    const f = h.siguiente
    const hay = `${prod}$B${f}=""`
    h.agregar([
      formula(`IF(${hay},"",${prod}A${f}&"")`),
      formula(`IF(${hay},"",${prod}B${f})`),
      formula(`IF(${hay},"",${prod}K${f})`),
      anotar(),
      formula(`IF(OR(C${f}="",D${f}=""),"",D${f}-C${f})`, undefined, { fontWeight: 'bold' }),
      formula(`IF(OR(E${f}="",${prod}E${f}=""),"",E${f}*${prod}E${f})`, FORMATO_PLATA),
    ])
  }
  return {
    sheet: PLANILLAS_GRATIS.inventario.hojas[2],
    data: h.filas,
    columns: [15, 30, 13, 11, 11, 16].map((width) => ({ width })),
    stickyRowsCount: h.renglon('encabezado'),
    conditionalFormatting: [negativoEnRojo(primera, 5, ultima, 6), negativoEnRojo(h.renglon('total'), 6, h.renglon('total'), 6)],
  }
}

// ---------------------------------------------------------------------------
// 3. EL CUADERNO DE FIADOS
// ---------------------------------------------------------------------------

const HOJA_CLIENTES = PLANILLAS_GRATIS.fiado.hojas[1]
const HOJA_FIADOS = PLANILLAS_GRATIS.fiado.hojas[2]

const CLIENTES_DE_EJEMPLO = [
  { cliente: 'Juana (ejemplo)', telefono: '', tope: 20000 },
  { cliente: 'Don Luis (ejemplo)', telefono: '', tope: 10000 },
] as const

const FIADOS_DE_EJEMPLO = [
  { dia: 1, cliente: 'Juana (ejemplo)', que: 'Pan, leche y té', fiado: 4350, abono: undefined },
  { dia: 3, cliente: 'Don Luis (ejemplo)', que: 'Abarrotes del mes', fiado: 12500, abono: undefined },
  { dia: 5, cliente: 'Juana (ejemplo)', que: 'Abono en efectivo', fiado: undefined, abono: 3000 },
] as const

const conBorde: CeldaConDatos = { borderStyle: 'thin', borderColor: BORDE }

function paraImprimir(): HojaDeExcel {
  const h = new Hoja()
  const ANCHO = 6
  h.agregar([titulo('Cuaderno de fiados', ANCHO)])
  // La raya para escribir a mano. Sin combinar celdas: una celda combinada
  // pierde el borde de las que tapa, y la raya quedaría cortada.
  const linea: CeldaConDatos = { bottomBorderStyle: 'thin', bottomBorderColor: BORDE, height: 24, alignVertical: 'bottom' }
  h.agregar([{ ...etiqueta('Cliente', true), ...linea }, { ...linea }, { ...linea }, { ...etiqueta('Teléfono', true), ...linea }, { ...linea }, { ...linea }])
  h.agregar([{ ...etiqueta('Tope', true), ...linea }, { ...linea }, { ...linea }, { ...etiqueta('Paga los días', true), ...linea }, { ...linea }, { ...linea }])
  h.vacia(10)
  const columnas = ['Fecha', 'Qué se llevó', 'Fiado', 'Abonó', 'Debe', 'Firma']
  h.agregar(columnas.map((c) => ({ value: c, fontWeight: 'bold' as const, backgroundColor: FONDO_DEL_TITULO, align: 'center' as const, height: 20, alignVertical: 'center' as const, ...conBorde })), 'encabezado')
  const primera = h.siguiente
  for (let i = 0; i < LINEAS_PARA_IMPRIMIR; i++) {
    const f = h.siguiente
    h.agregar([
      { ...conBorde, height: 21, type: Date, format: FORMATO_FECHA },
      { ...conBorde },
      { ...conBorde, type: Number, format: FORMATO_PLATA },
      { ...conBorde, type: Number, format: FORMATO_PLATA },
      // Lo que debe hasta esa línea: lo fiado menos lo abonado, de arriba hasta acá.
      { ...conBorde, ...(formula(`IF(AND(C${f}="",D${f}=""),"",SUM(C$${primera}:C${f})-SUM(D$${primera}:D${f}))`, FORMATO_PLATA) as CeldaConDatos), fontWeight: 'bold' },
      { ...conBorde },
    ])
  }
  h.vacia(6)
  h.agregar([nota('Una hoja por cliente. Si se llena, sigue en otra y anota en la primera línea lo que ya debía.', ANCHO)])
  h.agregar([firma(ANCHO)])
  return {
    sheet: PLANILLAS_GRATIS.fiado.hojas[0],
    data: h.filas,
    // A4 o carta, vertical: suma 86 de ancho y entra con los márgenes de siempre.
    columns: [10, 30, 11, 11, 11, 13].map((width) => ({ width })),
    showGridLines: false,
  }
}

function clientes(): HojaDeExcel {
  const h = new Hoja()
  const columnas = ['Cliente', 'Teléfono', 'Tope', 'Le fiaste', 'Te abonó', 'Debe', 'Le queda del tope', 'Aviso']
  const ANCHO = columnas.length
  h.agregar([titulo('Quién te debe', ANCHO)])
  h.agregar([
    indicacion(
      'Un cliente por renglón, escrito igual que en Movimientos. Lo fiado, lo abonado y lo que debe se calculan solos con lo que anotas allá. Si le pones tope, te avisa cuando lo pasa. Borra los dos de ejemplo.',
      ANCHO,
      32,
    ),
  ])
  const primera = 6
  const ultima = primera + RENGLONES_DE_CLIENTES - 1
  h.agregar([etiqueta('Total por cobrar', true), null, null, null, null, formula(`SUM(F${primera}:F${ultima})`, FORMATO_PLATA, { fontWeight: 'bold' })])
  h.vacia(8)
  h.agregar(columnas.map(encabezado), 'encabezado')
  if (h.siguiente !== primera) throw new Error('Los clientes quedaron descalzados')
  const mov = enHoja(HOJA_FIADOS)
  for (let i = 0; i < RENGLONES_DE_CLIENTES; i++) {
    const f = h.siguiente
    const ejemplo = CLIENTES_DE_EJEMPLO[i]
    h.agregar([
      anotar(undefined, ejemplo?.cliente),
      anotar(FORMATO_TEXTO, ejemplo?.telefono || undefined),
      anotar(FORMATO_PLATA, ejemplo?.tope),
      formula(`IF(A${f}="","",SUMIF(${mov}$B:$B,A${f},${mov}$D:$D))`, FORMATO_PLATA),
      formula(`IF(A${f}="","",SUMIF(${mov}$B:$B,A${f},${mov}$E:$E))`, FORMATO_PLATA),
      formula(`IF(A${f}="","",D${f}-E${f})`, FORMATO_PLATA, { fontWeight: 'bold' }),
      formula(`IF(OR(A${f}="",C${f}=""),"",C${f}-F${f})`, FORMATO_PLATA),
      formula(`IF(OR(A${f}="",C${f}=""),"",IF(F${f}>C${f},"Pasó el tope",""))`, undefined, { textColor: ROJO, fontWeight: 'bold' }),
    ])
  }
  h.vacia(8)
  h.agregar([firma(ANCHO)])
  return {
    sheet: HOJA_CLIENTES,
    data: h.filas,
    columns: [26, 15, 12, 12, 12, 12, 15, 14].map((width) => ({ width })),
    stickyRowsCount: h.renglon('encabezado'),
    conditionalFormatting: [negativoEnRojo(primera, 7, ultima, 7)],
  }
}

function fiados(): HojaDeExcel {
  const h = new Hoja()
  const columnas = ['Fecha', 'Cliente', 'Qué se llevó', 'Fiado', 'Abonó', 'Revisa']
  const ANCHO = columnas.length
  h.agregar([titulo('Lo que se fió y lo que se abonó', ANCHO)])
  h.agregar([
    indicacion(
      'Un renglón por cada fiado y por cada abono, con el cliente escrito igual que en la hoja Clientes. Lo fiado va en Fiado y lo que te pagó, en Abonó. Si un nombre no calza, Revisa te avisa. Borra los de ejemplo.',
      ANCHO,
      32,
    ),
  ])
  h.vacia(8)
  h.agregar(columnas.map(encabezado), 'encabezado')
  const cli = enHoja(HOJA_CLIENTES)
  for (let i = 0; i < RENGLONES_DE_FIADOS; i++) {
    const f = h.siguiente
    const ejemplo = FIADOS_DE_EJEMPLO[i]
    h.agregar([
      anotar(FORMATO_FECHA, ejemplo ? fechaDeEjemplo(ejemplo.dia) : undefined, { type: Date }),
      anotar(undefined, ejemplo?.cliente),
      anotar(undefined, ejemplo?.que),
      anotar(FORMATO_PLATA, ejemplo?.fiado),
      anotar(FORMATO_PLATA, ejemplo?.abono),
      formula(`IF(B${f}="","",IF(COUNTIF(${cli}$A:$A,B${f})=0,"No está en Clientes",""))`, undefined, { textColor: ROJO }),
    ])
  }
  return {
    sheet: HOJA_FIADOS,
    data: h.filas,
    columns: [12, 24, 32, 12, 12, 20].map((width) => ({ width })),
    stickyRowsCount: h.renglon('encabezado'),
  }
}

// ---------------------------------------------------------------------------
// Todas
// ---------------------------------------------------------------------------

const ARMADORES: Record<CodigoDePlanilla, () => HojaDeExcel[]> = {
  'cuadre-de-caja': () => [cuadreDelDia(), cuadreDelMes()],
  inventario: () => [productos(), movimientosDelInventario(), conteo()],
  fiado: () => [paraImprimir(), clientes(), fiados()],
}

/** Las hojas de una planilla, listas para `write-excel-file`. */
export function hojasDeLaPlanilla(codigo: CodigoDePlanilla): HojaDeExcel[] {
  return ARMADORES[codigo]()
}

/** Todo el texto escrito en una planilla (sin las fórmulas), para revisarlo como el de la vitrina. */
export function textosDeLaPlanilla(hojas: HojaDeExcel[]): string[] {
  return hojas.flatMap((hoja) => [
    hoja.sheet,
    ...hoja.data.flatMap((fila) => fila.flatMap((c) => (c !== null && c.type !== 'Formula' && typeof c.value === 'string' && c.value !== '' ? [c.value] : []))),
  ])
}

/** Las fórmulas de una planilla, para revisarlas. */
export function formulasDeLaPlanilla(hojas: HojaDeExcel[]): string[] {
  return hojas.flatMap((hoja) => hoja.data.flatMap((fila) => fila.flatMap((c) => (c !== null && c.type === 'Formula' ? [String(c.value)] : []))))
}
