import type { FilaDeClienteParaImportar } from '../api/clientes'
import type { FilaDeProductoParaImportar } from '../api/productos'
import { armarCsv, normalizarEncabezado, type Celda } from './exportar'
import { celdaATexto, type PlanillaLeida } from './planilla'
import { leerCantidad } from './numero-escrito'

/**
 * LA CARGA INICIAL: DE LA PLANILLA DEL COMERCIANTE A LO QUE ENTIENDE EL SERVIDOR.
 *
 * El recorrido que promete la landing es bajar la plantilla, llenarla, subirla
 * y confirmar. Esto es todo lo que pasa entre subir y confirmar, sin pantallas:
 * qué columnas se entienden, qué filas no se mandan y por qué, cómo se parte un
 * archivo grande y cómo se cuenta lo que va a pasar antes de escribir nada.
 */

// ---------------------------------------------------------------------------
// Las plantillas
// ---------------------------------------------------------------------------

export interface ColumnaDePlantilla {
  titulo: string
  /** Ancho en caracteres, para que el título se lea entero al abrirla. */
  ancho: number
  /** El valor de cada una de las dos filas de ejemplo. */
  ejemplos: [Celda, Celda]
  /** Se escribe como texto: un código de barras no es un número que se suma. */
  esTexto?: boolean
}

export interface Plantilla {
  /** Sin extensión: la pone quien la baja (.xlsx o .csv). */
  nombreDelArchivo: string
  hoja: string
  columnas: ColumnaDePlantilla[]
}

/**
 * La de productos. Lo obligatorio primero (el nombre y el precio) y el stock
 * al lado, que es lo que más se pide y lo que el que migra de otro sistema ya
 * tiene contado.
 */
export const PLANTILLA_DE_PRODUCTOS: Plantilla = {
  nombreDelArchivo: 'plantilla-de-productos',
  hoja: 'Productos',
  columnas: [
    { titulo: 'Producto', ancho: 28, ejemplos: ['Bebida cola 1,5 L', 'Pan amasado'] },
    { titulo: 'Precio', ancho: 10, ejemplos: [1990, 2500] },
    { titulo: 'Stock', ancho: 9, ejemplos: [24, 12.5] },
    { titulo: 'Código', ancho: 16, ejemplos: ['7801234567890', ''], esTexto: true },
    { titulo: 'Costo', ancho: 9, ejemplos: [1250, 1400] },
    { titulo: 'Categoría', ancho: 14, ejemplos: ['Bebidas', 'Panadería'] },
    { titulo: 'Marca', ancho: 14, ejemplos: ['', ''] },
    { titulo: 'Unidad', ancho: 8, ejemplos: ['un', 'kg'] },
    { titulo: 'IVA', ancho: 6, ejemplos: [19, 19] },
    { titulo: 'Stock mínimo', ancho: 13, ejemplos: [6, ''] },
    { titulo: 'SKU', ancho: 12, ejemplos: ['BEB-15', ''], esTexto: true },
  ],
}

export const PLANTILLA_DE_CLIENTES: Plantilla = {
  nombreDelArchivo: 'plantilla-de-clientes',
  hoja: 'Clientes',
  columnas: [
    { titulo: 'Cliente', ancho: 26, ejemplos: ['Comercial Los Andes', 'María José Soto'] },
    { titulo: 'RUT', ancho: 14, ejemplos: ['76.543.210-3', '12.345.678-5'], esTexto: true },
    { titulo: 'Correo', ancho: 24, ejemplos: ['contacto@ejemplo.cl', ''] },
    { titulo: 'Teléfono', ancho: 16, ejemplos: ['+56 9 1234 5678', '+56 9 8765 4321'], esTexto: true },
    { titulo: 'Dirección', ancho: 24, ejemplos: ['Av. Los Andes 1234', ''] },
    { titulo: 'Razón social', ancho: 26, ejemplos: ['Comercial Los Andes SpA', ''] },
    { titulo: 'Giro', ancho: 22, ejemplos: ['Venta al por mayor', ''] },
    { titulo: 'Comuna', ancho: 14, ejemplos: ['Ñuñoa', ''] },
    { titulo: 'Ciudad', ancho: 12, ejemplos: ['Santiago', ''] },
  ],
}

/** Los títulos y las dos filas de ejemplo, como grilla. */
export function grillaDeLaPlantilla(plantilla: Plantilla): Celda[][] {
  return [
    plantilla.columnas.map((c) => c.titulo),
    plantilla.columnas.map((c) => c.ejemplos[0]),
    plantilla.columnas.map((c) => c.ejemplos[1]),
  ]
}

/**
 * La plantilla como .xlsx: títulos en negrita, la fila de títulos fija al
 * bajar y cada columna con su ancho. `write-excel-file` (MIT) se baja recién
 * cuando alguien pide la plantilla.
 */
export async function plantillaEnExcel(plantilla: Plantilla): Promise<Blob> {
  const { default: escribirExcel } = await import('write-excel-file/universal')
  const [titulos, ...ejemplos] = grillaDeLaPlantilla(plantilla)
  const filas = [
    titulos.map((titulo) => ({ value: String(titulo), type: String, fontWeight: 'bold' as const })),
    ...ejemplos.map((fila) =>
      fila.map((valor, i) => {
        if (valor === null || valor === undefined || valor === '') return null
        return plantilla.columnas[i].esTexto || typeof valor === 'string'
          ? { value: String(valor), type: String }
          : { value: Number(valor), type: Number }
      }),
    ),
  ]
  return escribirExcel(filas, {
    sheet: plantilla.hoja,
    columns: plantilla.columnas.map((c) => ({ width: c.ancho })),
    stickyRowsCount: 1,
  }).toBlob()
}

/** La plantilla como CSV con BOM y punto y coma, para cuando el .xlsx no se puede armar. */
export function plantillaEnCsv(plantilla: Plantilla): string {
  return armarCsv(
    plantilla.columnas.map((c, i) => ({ encabezado: c.titulo, valor: (fila: Celda[]) => fila[i] })),
    grillaDeLaPlantilla(plantilla).slice(1),
  )
}

/**
 * ¿ES UNA DE LAS FILAS DE EJEMPLO DE LA PLANTILLA?
 *
 * El que baja la plantilla escribe sus productos debajo de los ejemplos y se
 * olvida de borrarlos. Sin esto, su catálogo nuevo arranca con una "Bebida cola
 * 1,5 L" que no vende. Solo cuenta la fila idéntica: si le cambió el precio,
 * ya es un producto suyo.
 */
export function esFilaDeEjemplo(plantilla: Plantilla, celdas: Record<string, string>): boolean {
  return [0, 1].some((k) =>
    plantilla.columnas.every(
      (c) => celdaATexto(c.ejemplos[k]) === (celdas[normalizarEncabezado(c.titulo)] ?? ''),
    ),
  )
}

// ---------------------------------------------------------------------------
// De la fila de la planilla a la del servidor
// ---------------------------------------------------------------------------

/** La primera columna que venga con algo, entre los nombres que se le dan a lo mismo. */
function primera(celdas: Record<string, string>, ...claves: string[]): string {
  for (const clave of claves) {
    const valor = celdas[clave]
    if (valor !== undefined && valor !== '') return valor
  }
  return ''
}

/**
 * LO VACÍO NO SE MANDA.
 *
 * Una celda vacía, o una columna que la planilla no trae, es "no dijo nada", y
 * el servidor lo entiende por la AUSENCIA del campo, no por un texto vacío. Pasó
 * probando contra el servidor de verdad: una planilla sin columna IVA mandaba
 * `tasaIva: ''`, el servidor lo leía como una tasa inválida y dejaba afuera
 * todas las filas, cuando la pantalla promete que con el producto y el precio
 * alcanza.
 */
function soloLoEscrito<T extends Record<string, string | number | undefined>>(campos: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(campos).filter(([, valor]) => valor !== undefined && valor !== ''),
  ) as Partial<T>
}

/** Los nombres con que se reconoce la columna del nombre del producto. */
export const COLUMNAS_DEL_NOMBRE_DE_PRODUCTO = ['producto', 'nombre', 'descripcion']
/** Los nombres con que se reconoce la columna del nombre del cliente. */
export const COLUMNAS_DEL_NOMBRE_DE_CLIENTE = ['cliente', 'nombre']

export interface FilaPreparada<F> {
  fila: F
  /** Para mostrar en la vista previa. */
  nombre: string
  /** Por qué NO se manda, si no se manda. */
  problema?: string
}

/**
 * EL STOCK COMO SE ESCRIBE EN CHILE: la coma es decimal ("12,5" es doce y
 * medio) y el punto con tres cifras detrás son los miles ("1.290" es mil
 * doscientos noventa).
 *
 * SE LEE CON EL MISMO LECTOR QUE LAS CANTIDADES DEL TRASPASO (`leerCantidad`,
 * revisión del 28-11-2026). Antes se borraban todos los puntos: "12.5", como
 * lo deja la balanza o una planilla en inglés, cargaba 125. Con el lector, el
 * punto con una o dos cifras detrás es decimal, y con tres son miles, como
 * se cuenta lo que se vende de a uno.
 *
 * El contrato lo pide como número, así que lo que no se entiende no se manda
 * adivinado: esa fila queda afuera con su motivo, igual que un precio mal
 * escrito. Vacío es "no dijo", y el producto se carga sin stock.
 */
export function leerStock(texto: string): { valor?: number; problema?: string } {
  const escrito = texto.trim()
  if (escrito === '') return {}
  if (/^-\s*\d/.test(escrito)) return { problema: 'El stock no puede ser negativo.' }
  const numero = leerCantidad(escrito, { porUnidad: true })
  if (numero === null || !Number.isFinite(numero)) return { problema: `El stock "${escrito}" no es un número.` }
  return { valor: numero }
}

/**
 * LA TASA DE IVA COMO LA ESCRIBE LA GENTE, en el código que entiende el
 * servidor: "19" o "0".
 *
 * El servidor solo acepta esos dos, y una lista con "Exento" en la columna IVA
 * dejaba afuera cada fila con "Tasa de IVA inválida". Lo que no se reconoce
 * pasa tal cual, para que el servidor diga qué fila y por qué.
 */
export function tasaEscrita(texto: string): string {
  const limpio = texto.replace('%', '').trim().toLowerCase()
  // Una celda con formato de porcentaje llega como 0,19.
  if (['19', '0,19', '0.19', 'si', 'sí', 'afecto', 'afecta', 'con iva'].includes(limpio)) return '19'
  if (['0', 'no', 'exento', 'exenta', 'e', 'sin iva'].includes(limpio)) return '0'
  return texto.trim()
}

/**
 * UN MONTO CON PUNTO DECIMAL, como lo escriben los sistemas en inglés.
 *
 * El servidor lee el punto como separador de miles ("1.290" es mil doscientos
 * noventa), así que un "1990.00" salido de otro sistema quedaba en $199.000
 * sin aviso. Un punto seguido de uno o dos dígitos al final no puede ser de
 * miles: ese se pasa a coma, que el servidor lee como decimal. "1.290" y
 * "12.990" no se tocan.
 */
export function montoEscrito(texto: string): string {
  const limpio = texto.trim()
  return /^\$?\s*\d+\.\d{1,2}$/.test(limpio) ? limpio.replace('.', ',') : texto
}

/**
 * Una fila de productos. Entiende los mismos títulos que entendía la carga por
 * CSV, más "Stock" y un par de nombres comunes en los archivos de otros
 * sistemas.
 */
export function filaDeProducto(celdas: Record<string, string>): FilaPreparada<FilaDeProductoParaImportar> {
  const nombre = primera(celdas, ...COLUMNAS_DEL_NOMBRE_DE_PRODUCTO)
  const stock = leerStock(primera(celdas, 'stock', 'stockinicial', 'existencias', 'existencia'))
  const tasaIva = tasaEscrita(primera(celdas, 'iva', 'tasaiva'))
  return {
    nombre,
    problema: stock.problema,
    fila: {
      // El nombre va siempre, aunque venga vacío: el servidor lo exige en cada
      // fila y marca "(sin nombre)" en esa sola, sin rechazar el archivo.
      nombre,
      ...soloLoEscrito({
        precio: montoEscrito(primera(celdas, 'precio', 'precioventa', 'preciodeventa')),
        costo: montoEscrito(primera(celdas, 'costo')),
        codigo: primera(celdas, 'codigo', 'codigodebarras'),
        // El código propio del negocio, aparte del de barras. "SKU", "Código
        // interno" o "Código propio": como lo traiga el Excel del sistema viejo.
        sku: primera(celdas, 'sku', 'codigointerno', 'codigopropio'),
        unidad: primera(celdas, 'unidad'),
        stockMinimo: primera(celdas, 'stockminimo'),
        tasaIva,
        marca: primera(celdas, 'marca'),
        categoria: primera(celdas, 'categoria'),
        esAlcohol: primera(celdas, 'esalcohol', 'alcohol'),
        // Lo interpreta el servidor: entiende el código del SII y las palabras.
        codigoIla: primera(celdas, 'impuestoalasbebidas', 'impuestobebidas', 'ila', 'codigoila'),
        codigosAlternativos: primera(celdas, 'codigosalternativos', 'otroscodigos'),
        precioMayorista: montoEscrito(primera(celdas, 'preciomayorista', 'mayorista')),
        mayoristaDesde: primera(celdas, 'mayoristadesde', 'desde'),
        stockInicial: stock.valor,
      }),
    },
  }
}

/** Una fila de clientes, con los mismos títulos que entendía la carga por CSV. */
export function filaDeCliente(celdas: Record<string, string>): FilaPreparada<FilaDeClienteParaImportar> {
  const nombre = primera(celdas, ...COLUMNAS_DEL_NOMBRE_DE_CLIENTE)
  return {
    nombre,
    fila: {
      nombre,
      ...soloLoEscrito({
        rut: primera(celdas, 'rut'),
        email: primera(celdas, 'email', 'correo'),
        telefono: primera(celdas, 'telefono', 'fono'),
        direccion: primera(celdas, 'direccion'),
        razonSocial: primera(celdas, 'razonsocial'),
        giro: primera(celdas, 'giro'),
        comuna: primera(celdas, 'comuna'),
        ciudad: primera(celdas, 'ciudad'),
      }),
    },
  }
}

// ---------------------------------------------------------------------------
// Lo que se manda y lo que se cuenta
// ---------------------------------------------------------------------------

export interface ProblemaDeFila {
  /** Fila de la hoja. */
  numero: number
  nombre: string
  motivo: string
}

export interface AvisoDeFila {
  numero: number
  nombre: string
  aviso: string
}

export interface Preparadas<F> {
  /** Lo que va al servidor, cada una con su fila de la hoja. */
  enviar: { numero: number; fila: F }[]
  /** Lo que no se manda, con su motivo. */
  problemas: ProblemaDeFila[]
  /** Cuántas filas de ejemplo de la plantilla se dejaron afuera. */
  ejemplos: number
}

/** Pasa cada fila por sus reglas: se manda, queda afuera con motivo, o es un ejemplo. */
export function prepararFilas<F>(
  leida: PlanillaLeida,
  plantilla: Plantilla,
  preparar: (celdas: Record<string, string>) => FilaPreparada<F>,
): Preparadas<F> {
  const preparadas: Preparadas<F> = { enviar: [], problemas: [], ejemplos: 0 }
  for (const { numero, celdas } of leida.filas) {
    if (esFilaDeEjemplo(plantilla, celdas)) {
      preparadas.ejemplos++
      continue
    }
    const { fila, nombre, problema } = preparar(celdas)
    if (problema !== undefined) preparadas.problemas.push({ numero, nombre: nombre || '(sin nombre)', motivo: problema })
    else preparadas.enviar.push({ numero, fila })
  }
  return preparadas
}

/** `true` si la planilla no trae ninguna de esas columnas. */
export function faltaLaColumna(leida: PlanillaLeida, nombres: readonly string[]): boolean {
  return !nombres.some((nombre) => leida.encabezados.includes(nombre))
}

/** Lo que contesta el servidor al importar (o al simular), productos y clientes por igual. */
export interface ResumenDeCarga {
  creados: number
  actualizados: number
  errores: number
  filas: Array<{
    /** Posición en lo que se mandó, desde 1. */
    fila: number
    resultado: 'creado' | 'actualizado' | 'error'
    nombre: string
    motivo?: string
    aviso?: string
    /**
     * Solo productos: el costo que la fila le cambia a uno que ya estaba, con el
     * de antes y el de después. No viene si el costo queda igual.
     */
    costo?: { antes: number | null; despues: number }
  }>
}

/**
 * Cuántas filas van en cada pedido. El servidor no acepta más de 2.000 por vez
 * (un catálogo entero de supermercado): un archivo más grande se manda en
 * partes, una detrás de otra, nunca juntas. Juntas, dos partes podrían crear dos
 * veces el mismo producto.
 */
export const FILAS_POR_PEDIDO = 2000

/**
 * Manda las filas en partes y junta las respuestas como si hubiera sido una
 * sola: la `fila` de cada resultado queda contada desde el principio del
 * archivo, no desde el principio de su parte.
 *
 * NO REINTENTA: si una parte falla, el error sube tal cual. Las partes que ya
 * entraron quedaron cargadas, y subir el mismo archivo otra vez las actualiza
 * sin repetir nada.
 */
export async function mandarEnPartes<F>(
  filas: F[],
  mandar: (parte: F[]) => Promise<ResumenDeCarga>,
  alAvanzar?: (listas: number) => void,
): Promise<ResumenDeCarga> {
  const junto: ResumenDeCarga = { creados: 0, actualizados: 0, errores: 0, filas: [] }
  for (let desde = 0; desde < filas.length; desde += FILAS_POR_PEDIDO) {
    const parte = filas.slice(desde, desde + FILAS_POR_PEDIDO)
    const respuesta = await mandar(parte)
    junto.creados += respuesta.creados
    junto.actualizados += respuesta.actualizados
    junto.errores += respuesta.errores
    junto.filas.push(...respuesta.filas.map((f) => ({ ...f, fila: f.fila + desde })))
    alAvanzar?.(desde + parte.length)
  }
  return junto
}

/** Lo que se le muestra al comerciante: antes de importar, y después. */
export interface Revision {
  seCrean: number
  seActualizan: number
  /** Las filas que no entran, con su fila de la hoja y el motivo, en orden. */
  problemas: ProblemaDeFila[]
  /** Las que entran con algo que conviene saber. */
  avisos: AvisoDeFila[]
  /** Cuántas filas de ejemplo de la plantilla quedaron afuera. */
  ejemplos: number
  /**
   * A cuántos de los que ya estaban la planilla les cambia el costo. El costo
   * de la ficha es el promedio de las compras: la lista bajada antes de la
   * última factura lo devuelve al de antes, y eso tiene que verse antes de subir.
   */
  cambianDeCosto: number
  /**
   * De esos, a cuántos ya tenían costo (#100 de la lista del 29-11): son los
   * que "Dejar los costos como están" deja quietos. A los que no tenían costo
   * se les pone el de la planilla igual: esa celda la escribió alguien.
   */
  cambianDeCostoQueYaTenian: number
}

/**
 * Junta lo que se descartó acá con lo que dijo el servidor, y lo cuenta todo
 * por FILA DE LA HOJA: el servidor numera según lo que recibió, que no es lo
 * mismo que la planilla (sin el título, sin las vacías, sin los ejemplos).
 */
export function revisar<F>(preparadas: Preparadas<F>, resumen: ResumenDeCarga): Revision {
  const numeroDe = (fila: number) => preparadas.enviar[fila - 1]?.numero ?? fila
  const problemas = [
    ...preparadas.problemas,
    ...resumen.filas
      .filter((f) => f.resultado === 'error')
      .map((f) => ({ numero: numeroDe(f.fila), nombre: f.nombre, motivo: f.motivo ?? 'No se pudo cargar' })),
  ].sort((a, b) => a.numero - b.numero)
  const avisos = resumen.filas
    .filter((f) => f.resultado !== 'error' && f.aviso)
    .map((f) => ({ numero: numeroDe(f.fila), nombre: f.nombre, aviso: f.aviso as string }))
    .sort((a, b) => a.numero - b.numero)
  return {
    seCrean: resumen.creados,
    seActualizan: resumen.actualizados,
    problemas,
    avisos,
    ejemplos: preparadas.ejemplos,
    cambianDeCosto: resumen.filas.filter((f) => f.resultado === 'actualizado' && f.costo !== undefined).length,
    cambianDeCostoQueYaTenian: resumen.filas.filter(
      (f) => f.resultado === 'actualizado' && f.costo !== undefined && f.costo.antes !== null,
    ).length,
  }
}

/**
 * LO QUE DICE LA VISTA PREVIA CUANDO LA PLANILLA CAMBIA COSTOS (revisión del
 * 28-11-2026). La lista que se baja trae la columna Costo, y el costo de cada
 * producto es el promedio de lo que se le compró: subir de nuevo una lista
 * bajada antes de la última factura lo devolvía al de antes sin que nadie lo
 * notara. `null` si no cambia ninguno.
 */
export function avisoDeCostosQueCambian(cuantos: number, cosas: { singular: string; plural: string }): string | null {
  if (cuantos <= 0) return null
  const cuales = cuantos === 1 ? `1 ${cosas.singular} que ya tenías` : `${cuantos.toLocaleString('es-CL')} ${cosas.plural} que ya tenías`
  return (
    `Cambia el costo de ${cuales}. El costo es el promedio de lo que compraste: ` +
    'si bajaste esta lista antes de tu última compra, el de la planilla es el de antes. ' +
    'Para dejarlos como están, marca "Dejar los costos como están", o borra la columna Costo y vuelve a subirla.'
  )
}

/**
 * LA CASILLA "DEJAR LOS COSTOS COMO ESTÁN" (#100 de la lista del 29-11).
 *
 * El servidor no sabe qué costo traía la lista cuando se bajó, así que la
 * vista previa deja elegir que la planilla no toque el costo de lo que ya
 * tenía uno. Aparece solo si a alguno de esos le cambia el costo, y parte
 * marcada: el costo de la ficha sale de las compras, y pisarlo sin querer es
 * lo que se quiere evitar. `null` si no hay nada que dejar.
 */
export function casillaDeLosCostos(
  revision: Pick<Revision, 'cambianDeCostoQueYaTenian'>,
  cosas: { singular: string; plural: string },
): { texto: string; marcadaAlEmpezar: boolean } | null {
  const cuantos = revision.cambianDeCostoQueYaTenian
  if (cuantos <= 0) return null
  const cuales = cuantos === 1 ? `del ${cosas.singular} que ya tenía costo` : `de los ${cuantos.toLocaleString('es-CL')} ${cosas.plural} que ya tenían costo`
  return { texto: `Dejar los costos como están: no cambiar el costo ${cuales}`, marcadaAlEmpezar: true }
}
