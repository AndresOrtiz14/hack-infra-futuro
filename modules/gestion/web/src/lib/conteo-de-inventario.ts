import { paraComparar } from './buscar'
import { formasDelCodigo } from './codigo-barras'
import { leerCantidad } from './numero-escrito'
import type { PlanillaLeida } from './planilla'
import { presentacionDelCodigo } from './presentaciones'
import type { Presentacion } from '../api/productos'

/**
 * LA TOMA DE INVENTARIO, EN LA PANTALLA.
 *
 * Antes se recontaba de a un producto, en una ventana, y el número que se
 * escribía se fijaba al guardar: lo vendido entre contar y guardar se borraba.
 * Ahora se cuenta la lista entera (o se sube la planilla del conteo), cada fila
 * recuerda a qué hora se contó, y el servidor aplica la diferencia contra lo
 * que había a esa hora.
 */

/** Lo contado de un producto: lo escrito (como lo lee `Number()`) y cuándo. */
export interface Contado {
  valor: string
  /** ISO. La hora en que se escribió el número: es la que vale para el servidor. */
  momento: string
  /**
   * La clave del intento con que se mandó ESTE número, mientras no se sepa si
   * entró (revisión del 28-11-2026, #109). El reintento va con la misma: si
   * había entrado, el servidor contesta "ya estaba" y no corrige dos veces.
   * Corregir el número lo reemplaza por uno sin clave, que va con una nueva:
   * con la vieja, el servidor contestaba "ya estaba" y la corrección se perdía.
   */
  clave?: string
}

/** Diferencia de una fila: contado menos lo que dice el sistema, en unidades y en plata. */
export function diferenciaDeLaFila(
  contado: number,
  sistema: number,
  costo: number | null | undefined,
): { unidades: number; pesos: number | null } {
  const unidades = Math.round((contado - sistema) * 1000) / 1000
  return {
    unidades,
    pesos: costo === null || costo === undefined ? null : Math.round(unidades * costo),
  }
}

/** Las filas que ya tienen un número que se entiende. */
export function contadosValidos(
  contados: Record<string, Contado>,
): Array<{ productoId: string; contado: number; momento: string }> {
  return Object.entries(contados).flatMap(([productoId, c]) => {
    const n = Number(c.valor)
    return c.valor.trim() !== '' && Number.isFinite(n) && n >= 0
      ? [{ productoId, contado: n, momento: c.momento }]
      : []
  })
}

export interface ResumenDelConteo {
  contados: number
  conDiferencia: number
  /** Plata que falta (contado menos que el sistema), en positivo. */
  faltan: number
  /** Plata que sobra (contado más que el sistema). */
  sobran: number
}

/** Lo que dice la barra de abajo antes de guardar. */
export function resumenDelConteo(
  filas: Array<{ contado: number; sistema: number; costo: number | null | undefined }>,
): ResumenDelConteo {
  let faltan = 0
  let sobran = 0
  let conDiferencia = 0
  for (const f of filas) {
    const { unidades, pesos } = diferenciaDeLaFila(f.contado, f.sistema, f.costo)
    if (unidades !== 0) conDiferencia += 1
    if (pesos !== null && pesos < 0) faltan += -pesos
    if (pesos !== null && pesos > 0) sobran += pesos
  }
  return { contados: filas.length, conDiferencia, faltan, sobran }
}

/** En tandas: un envío de 800 productos no puede quedar colgado minutos en un solo pedido. */
export function enTandas<T>(lista: readonly T[], tamano = 200): T[][] {
  const tandas: T[][] = []
  for (let i = 0; i < lista.length; i += tamano) tandas.push(lista.slice(i, i + tamano))
  return tandas
}

/** Cómo puede llamarse cada columna en la planilla del conteo (títulos ya normalizados). */
const COLUMNAS = {
  codigo: ['codigo', 'cod', 'sku', 'codigodebarras', 'codigobarras', 'barras', 'ean'],
  nombre: ['producto', 'nombre', 'descripcion', 'articulo', 'item'],
  contado: ['contado', 'conteo', 'cantidadcontada', 'cantidad', 'fisico', 'stockfisico', 'stockcontado', 'hay'],
}

function columna(encabezados: string[], cuales: string[]): string | null {
  return cuales.find((c) => encabezados.includes(c)) ?? null
}

export interface ProductoParaElConteo {
  id: string
  nombre: string
  codigo: string | null
  codigosAlternativos?: string[]
  unidad: string
}

export interface PlanillaDelConteo {
  encontrados: Array<{ productoId: string; contado: number }>
  /** Filas que no se pudieron usar, con el número de fila de la hoja y por qué. */
  problemas: Array<{ fila: number; motivo: string }>
}

/**
 * LA PLANILLA DEL CONTEO: una columna con el código o el nombre del producto y
 * otra con lo contado. Es lo que trae la gente que cuenta en papel o en Excel
 * y después lo pasa: antes la planilla de productos no corregía el stock de lo
 * que ya existía, así que no había por dónde subirla.
 *
 * Se busca por código (o código alternativo) y, si no hay código, por nombre
 * exacto sin tildes ni mayúsculas. La fila vacía en "Contado" se salta: es lo
 * que no se contó, no un cero.
 */
export function leerPlanillaDelConteo(
  planilla: PlanillaLeida,
  productos: readonly ProductoParaElConteo[],
): PlanillaDelConteo {
  const colCodigo = columna(planilla.encabezados, COLUMNAS.codigo)
  const colNombre = columna(planilla.encabezados, COLUMNAS.nombre)
  const colContado = columna(planilla.encabezados, COLUMNAS.contado)
  if (colContado === null || (colCodigo === null && colNombre === null)) {
    return {
      encontrados: [],
      problemas: [
        {
          fila: 1,
          motivo:
            'La planilla necesita una columna "Contado" y otra "Código" o "Producto". Baja la planilla para contar y úsala de base.',
        },
      ],
    }
  }

  const porCodigo = new Map<string, ProductoParaElConteo>()
  const porNombre = new Map<string, ProductoParaElConteo>()
  for (const p of productos) {
    for (const c of [p.codigo, ...(p.codigosAlternativos ?? [])]) {
      if (c) porCodigo.set(c.trim().toLowerCase(), p)
    }
    porNombre.set(paraComparar(p.nombre), p)
  }

  const encontrados = new Map<string, number>()
  const problemas: PlanillaDelConteo['problemas'] = []
  for (const fila of planilla.filas) {
    const textoContado = (fila.celdas[colContado] ?? '').trim()
    if (textoContado === '') continue
    const codigo = colCodigo === null ? '' : (fila.celdas[colCodigo] ?? '').trim().toLowerCase()
    const nombre = colNombre === null ? '' : paraComparar(fila.celdas[colNombre] ?? '')
    const producto = (codigo !== '' ? porCodigo.get(codigo) : undefined) ?? (nombre !== '' ? porNombre.get(nombre) : undefined)
    if (producto === undefined) {
      problemas.push({
        fila: fila.numero,
        motivo: `No encontramos "${(colNombre !== null && fila.celdas[colNombre]) || codigo}" entre tus productos.`,
      })
      continue
    }
    const contado = leerCantidad(textoContado)
    if (contado === null || contado < 0) {
      problemas.push({ fila: fila.numero, motivo: `"${textoContado}" no se entiende como cantidad.` })
      continue
    }
    encontrados.set(producto.id, contado)
  }
  return {
    encontrados: [...encontrados].map(([productoId, contado]) => ({ productoId, contado })),
    problemas,
  }
}

/** Dónde se guarda el conteo a medias, por negocio, persona y local. */
export function claveDelBorrador(tenantId: string, usuarioId: string, sucursal: string | null): string {
  return `gestio.conteo:${tenantId}:${usuarioId}:${sucursal ?? 'sin-local'}`
}

/** Lo que ya se ajustó en esta toma: el número que entró y cuándo. */
export interface Guardado {
  contado: number
  /** ISO. Cuándo se guardó. */
  momento: string
}

export interface BorradorDelConteo {
  clave: string
  contados: Record<string, Contado>
  /**
   * Lo que ya se mandó y entró, por producto (25-10-2026, contar por estante):
   * así el estante terminado sigue diciendo "Listo" aunque ya no tenga nada
   * escrito. Un borrador de antes no lo trae: se toma como nada guardado.
   */
  guardados?: Record<string, Guardado>
}

/**
 * EL CONTEO A MEDIAS SOBREVIVE A CERRAR LA PESTAÑA. Contar una bodega lleva
 * horas y el notebook se apaga; perder lo contado es tener que volver a
 * empezar. Si el navegador no deja guardar (ventana privada), se sigue sin él.
 */
export function leerBorrador(clave: string): BorradorDelConteo | null {
  try {
    const crudo = localStorage.getItem(clave)
    if (crudo === null) return null
    const leido = JSON.parse(crudo) as BorradorDelConteo
    if (typeof leido?.clave !== 'string' || typeof leido.contados !== 'object' || leido.contados === null) return null
    const guardados = typeof leido.guardados === 'object' && leido.guardados !== null ? leido.guardados : {}
    return { clave: leido.clave, contados: leido.contados, guardados }
  } catch {
    return null
  }
}

/** `false` si el navegador no dejó guardarlo: la pantalla avisa que no cierre sin terminar. */
export function guardarBorrador(clave: string, borrador: BorradorDelConteo): boolean {
  try {
    localStorage.setItem(clave, JSON.stringify(borrador))
    return true
  } catch {
    /* sin almacenamiento: se cuenta igual */
    return false
  }
}

export function borrarBorrador(clave: string): void {
  try {
    localStorage.removeItem(clave)
  } catch {
    /* nada que borrar */
  }
}

/**
 * EL PRODUCTO QUE LEYÓ EL ESCÁNER DEL CONTEO, con la misma regla del mostrador
 * (re-auditoría del 19-10): el UPC-A de 12 dígitos y su EAN-13 con un cero
 * adelante son el mismo código, y la pistola manda uno u otro según cómo esté
 * configurada (`formasDelCodigo`). Antes el conteo comparaba el texto tal cual
 * y decía "no encontramos el código" de un producto que el mostrador sí vende.
 */
export function productoDelCodigo<P extends { codigo?: string | null; codigosAlternativos?: readonly string[] | null }>(
  leido: string,
  productos: readonly P[],
): P | undefined {
  const formas = formasDelCodigo(leido)
  if (formas[0] === '') return undefined
  return productos.find((p) =>
    [p.codigo ?? '', ...(p.codigosAlternativos ?? [])]
      .filter((c) => c.trim() !== '')
      .some((c) => formasDelCodigo(c).some((forma) => formas.includes(forma))),
  )
}

/**
 * LO QUE LEYÓ EL ESCÁNER DEL CONTEO, Y CUÁNTO SUMA (revisión del 24-10).
 *
 * Además del código del producto, la pistola puede leer el de la CAJA o el
 * six-pack (una presentación con su propio código): es ese producto, y suma lo
 * que la caja trae (24 latas), no una. Y si no es un código de barras, puede
 * ser el SKU del negocio ("CR-470"), que es como se ordena la bodega. Antes
 * todo eso caía en "no encontramos el código".
 */
export function lecturaDelConteo<
  P extends {
    codigo?: string | null
    codigosAlternativos?: readonly string[] | null
    sku?: string | null
    presentaciones?: Presentacion[] | null
  },
>(leido: string, productos: readonly P[]): { producto: P; suma: number; presentacion: string | null } | undefined {
  const directo = productoDelCodigo(leido, productos)
  if (directo !== undefined) return { producto: directo, suma: 1, presentacion: null }
  const deCaja = presentacionDelCodigo(productos, leido)
  if (deCaja !== null) {
    return { producto: deCaja.producto, suma: deCaja.presentacion.equivalencia, presentacion: deCaja.presentacion.nombre }
  }
  const sku = leido.trim().toUpperCase()
  if (sku === '') return undefined
  const porSku = productos.find((p) => (p.sku ?? '').trim().toUpperCase() === sku)
  return porSku === undefined ? undefined : { producto: porSku, suma: 1, presentacion: null }
}

/** Lo mínimo de la diferencia que mide el servidor (ver `DiferenciaDelConteo`). */
export interface DiferenciaEnPlata {
  plata: number
  plataMovida: number
  porcentaje: number
  grande: boolean
  productos: Array<{ productoId: string; descripcion: string; diferencia: number; plata: number | null }>
}

/**
 * LA DIFERENCIA EN PLATA DE UN CONTEO QUE SE GUARDÓ EN VARIAS TANDAS
 * (24-10-2026): la plata se suma, es grande si alguna tanda lo fue, y los
 * productos se juntan del que más plata movió al que menos. El porcentaje de
 * cada tanda es sobre lo suyo: se queda el mayor, que es el que prendió el aviso.
 */
export function juntarDiferencias(
  a: DiferenciaEnPlata | undefined,
  b: DiferenciaEnPlata | undefined,
): DiferenciaEnPlata | undefined {
  if (a === undefined) return b
  if (b === undefined) return a
  return {
    plata: a.plata + b.plata,
    plataMovida: a.plataMovida + b.plataMovida,
    porcentaje: Math.max(a.porcentaje, b.porcentaje),
    grande: a.grande || b.grande,
    productos: [...a.productos, ...b.productos].sort((x, y) => Math.abs(y.plata ?? 0) - Math.abs(x.plata ?? 0)),
  }
}

/**
 * LA DIFERENCIA EN PLATA, EN PALABRAS (24-10-2026). El servidor ya la medía al
 * guardar (y le avisaba al dueño si era grande), pero la pantalla solo decía
 * cuántos productos se corrigieron: el que contaba no sabía si faltaron $2.000
 * o $200.000. A costo y sin IVA. `null` si no hay nada que decir.
 */
export function diferenciaEnPalabras(d: DiferenciaEnPlata | undefined, clp: (n: number) => string): {
  titular: string
  detalle: string | null
  grande: boolean
} | null {
  if (d === undefined || d.plataMovida === 0) return null
  const titular =
    d.plata < 0
      ? `Faltó mercadería por ${clp(-d.plata)}, al costo y sin IVA`
      : d.plata > 0
        ? `Sobró mercadería por ${clp(d.plata)}, al costo y sin IVA`
        : `Lo que faltó y lo que sobró se compensan, al costo y sin IVA`
  // Lo que sobró no tapa lo que faltó: si hay de los dos, se dice cuánto se movió.
  const detalle = Math.abs(d.plata) !== d.plataMovida ? `En total se movieron ${clp(d.plataMovida)} entre lo que faltó y lo que sobró.` : null
  return { titular, detalle, grande: d.grande }
}
