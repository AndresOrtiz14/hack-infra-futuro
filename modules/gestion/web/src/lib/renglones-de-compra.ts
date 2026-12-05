import type { ArticuloCompraInput, Emparejamiento } from '../api/proveedores'
import { normalizarTextoDeFactura } from '../api/proveedores'
import type { Presentacion } from '../api/productos'
import { paraComparar } from './buscar'
import { clp } from './format'
import { DECIMAS_DE_TASA_ILA, esCodigoIla, type CodigoIla } from './impuesto-a-las-bebidas'
import { llevaIvaAparte } from './estado-de-compra'
import { presentacionDelCodigo, presentacionesParaComprar } from './presentaciones'
import { sePesaOMide } from './unidades'
import { rutValido } from './rut'

/**
 * LLEGÓ MERCADERÍA: LOS RENGLONES DE LA COMPRA, ESCANEANDO.
 *
 * La compra se anotaba como un formulario: un renglón vacío, elegir el
 * producto, escribir cuántos, y "+ Otro renglón" para el siguiente. Con la
 * caja del distribuidor abierta en el mesón eso son veinte vueltas de lo mismo.
 * Ahora se anota como se vende: se pasa el lector (o se escribe) y cada
 * producto agrega su renglón arriba. Pasar dos veces la misma caja suma una,
 * no duplica el renglón.
 *
 * Acá vive lo que se puede probar sin montar la pantalla (`AnotarCompra`):
 * cuándo dos lecturas son el mismo renglón, con qué presentación nace, cuánto
 * suma cada uno y qué se le manda al servidor.
 */

/** Un renglón de la compra mientras se anota. */
export interface RenglonDeCompra {
  /** Identidad del renglón en pantalla: sube al tope al reescanear y los campos no se mezclan. */
  id: string
  productoId: string
  /** Cómo viene escrito en la factura del proveedor. Vacío = no se escribió. */
  descripcion: string
  /** Normalizado como lo entrega `CampoCantidad` ("0.5", no "0,5"). */
  cantidad: string
  precioUnitario: string
  tasaIva: '19' | '0'
  /** Lo que se tiró al abrir el cajón. Se pagó igual y sale como merma. */
  descartado: string
  /** La cantidad viene en bultos (sacos, cajas) y no en la unidad de venta. Servidor de antes. */
  enBultos: boolean
  /** En qué presentación de compra viene (la caja de 24). '' = unidades sueltas. */
  presentacionId: string
  /** El impuesto a las bebidas que paga el producto, sacado de su ficha. */
  codigoIla: CodigoIla | null
}

/** Lo que el renglón necesita saber del producto. */
export interface ProductoDeLaCompra {
  id: string
  nombre: string
  unidad: string
  tasaIva?: '19' | '0' | null
  codigoIla?: CodigoIla | null
  costo?: number | null
  /** Cómo se compra, con el servidor de antes ("Saco de 25 kg"). */
  presentacion?: string | null
  unidadesPorBulto?: number | null
  presentaciones?: Presentacion[] | null
}

/**
 * CON QUÉ CANTIDAD NACE UN RENGLÓN ESCANEADO: uno, porque pasar el lector es
 * decir "llegó uno de estos".
 *
 * El formulario de antes nacía vacío (`CANTIDAD_DE_RENGLON_NUEVO`) porque un
 * "1" que no se seleccionaba al tocarlo terminaba en 124 cuando se escribía 24.
 * Acá el campo se selecciona entero al tocarlo, así que escribir 24 deja 24.
 *
 * Lo que se pesa NO nace con uno: un kilo de queso no es lo que llegó, y el
 * botón "Anotar compra" no se prende hasta que alguien escriba cuánto.
 */
export const CANTIDAD_AL_ESCANEAR = '1'

/** El valor de "Cómo viene" para el bulto del servidor de antes (sin lista de presentaciones). */
export const COMO_VIENE_EN_BULTOS = '__bulto'

/** Lo que trae una lectura del lector (o un producto elegido de la lista). */
export interface Llegada {
  productoId: string
  presentacionId: string
  enBultos: boolean
  descripcion: string
}

/** Se cuenta de a uno: todo lo que no se pesa ni se mide. */
export function seCuentaDeAUno(producto: Pick<ProductoDeLaCompra, 'unidad'> | undefined): boolean {
  return !sePesaOMide(producto?.unidad)
}

/** El impuesto a las bebidas de la ficha, o null si no paga. */
export function ilaDe(producto: { codigoIla?: string | null } | undefined): CodigoIla | null {
  const codigo = producto?.codigoIla
  return esCodigoIla(codigo) ? codigo : null
}

/**
 * LO QUE LA MEMORIA DEL PROVEEDOR DICE DE LO ESCRITO.
 *
 * Si ese texto ya se emparejó con un producto en otra factura de este
 * proveedor, es ese producto: "QUESO GAUDA LAMINADO X 1KG" es el Queso. Solo
 * con el texto entero (normalizado igual que el servidor): una parte no es la
 * misma línea de la factura. El producto que se borró no se propone.
 */
export function productoRecordado<P extends { id: string }>(
  consulta: string,
  memoria: readonly Emparejamiento[],
  productos: readonly P[],
): P | null {
  const texto = normalizarTextoDeFactura(consulta)
  if (texto === '') return null
  const recordado = memoria.find((e) => e.textoNormalizado === texto)
  if (recordado === undefined) return null
  return productos.find((p) => p.id === recordado.productoId) ?? null
}

/** El recordado primero en la lista, sin repetirlo. */
export function opcionesConElRecordado<P extends { id: string }>(opciones: readonly P[], recordado: P | null): P[] {
  if (recordado === null) return [...opciones]
  return [recordado, ...opciones.filter((p) => p.id !== recordado.id)]
}

/** La presentación de compra que el producto todavía tiene con ese id, o undefined. */
function presentacionVigente(producto: ProductoDeLaCompra, id: string | null | undefined): Presentacion | undefined {
  if (!id) return undefined
  return (producto.presentaciones ?? []).find((p) => p.id === id)
}

/**
 * CON QUÉ PRESENTACIÓN NACE EL RENGLÓN.
 *
 * 1. El código que se leyó es el de la caja (la caja tiene su propio código):
 *    es esa caja, no una lata.
 * 2. Lo escrito es como este proveedor llama al producto en su factura: viene
 *    como venía la última vez, y el texto queda como el del papel (así la
 *    memoria se sigue afinando).
 * 3. Este proveedor siempre lo trajo de una sola forma: esa. Si lo trajo de
 *    dos, no se adivina.
 * 4. Si no, unidades sueltas. Se cambia en "Cómo viene".
 *
 * PROPONE, NO APLICA A LA FUERZA: la persona lo cambia en el renglón.
 */
export function loQueLlega(input: {
  producto: ProductoDeLaCompra
  consulta: string
  memoria: readonly Emparejamiento[]
}): Llegada {
  const { producto, consulta, memoria } = input
  const base = { productoId: producto.id, presentacionId: '', enBultos: false, descripcion: '' }

  const porCodigo = presentacionDelCodigo([producto], consulta)
  if (porCodigo !== null) return { ...base, presentacionId: porCodigo.presentacion.id }

  const texto = normalizarTextoDeFactura(consulta)
  const delTexto = memoria.find((e) => e.textoNormalizado === texto && e.productoId === producto.id)
  if (delTexto !== undefined) {
    return { ...base, ...comoVinoLaUltimaVez(producto, delTexto), descripcion: consulta.trim() }
  }

  const delProducto = memoria.filter((e) => e.productoId === producto.id)
  const formas = new Set(delProducto.map((e) => `${e.presentacionId ?? ''}|${e.enBultos === true}`))
  if (delProducto.length > 0 && formas.size === 1) return { ...base, ...comoVinoLaUltimaVez(producto, delProducto[0]) }
  return base
}

function comoVinoLaUltimaVez(
  producto: ProductoDeLaCompra,
  recordado: Emparejamiento,
): { presentacionId: string; enBultos: boolean } {
  // La caja en que venía la última vez, si el producto todavía la tiene.
  const caja = presentacionVigente(producto, recordado.presentacionId)
  if (caja !== undefined) return { presentacionId: caja.id, enBultos: false }
  // El bulto de antes, solo si el producto sigue declarando cómo se compra.
  const enBultos = recordado.enBultos === true && bultoDeAntes(producto) !== null
  return { presentacionId: '', enBultos }
}

/** Dos lecturas son el mismo renglón si son el mismo producto y vienen igual. */
function mismoRenglon(r: RenglonDeCompra, llegada: Llegada): boolean {
  return r.productoId === llegada.productoId && r.presentacionId === llegada.presentacionId && r.enBultos === llegada.enBultos
}

/**
 * AGREGAR LO QUE SE ESCANEÓ.
 *
 * Si ya hay un renglón del mismo producto que viene igual (la misma caja),
 * suma uno y sube al tope. Si no, nace uno nuevo arriba: lo último que se pasó
 * es lo que la persona está mirando. Devuelve también cuál destacar como
 * "Recién escaneado".
 *
 * La caja y la lata del mismo producto son renglones distintos: diez cajas de
 * 24 y seis latas sueltas no se suman entre sí.
 */
export function agregarLlegada(
  renglones: readonly RenglonDeCompra[],
  llegada: Llegada,
  producto: ProductoDeLaCompra,
  idNuevo: string,
  /**
   * El papel de la compra, para que el precio del renglón nuevo parta en lo
   * que el producto costó hasta hoy, en los términos de ese papel (#117 de la
   * lista del 29-11). Sin él, el precio parte vacío como antes.
   */
  tipoDocumento?: string,
): { renglones: RenglonDeCompra[]; destacado: string } {
  const deAUno = seCuentaDeAUno(producto)
  const existente = renglones.find((r) => mismoRenglon(r, llegada))
  if (existente !== undefined) {
    const actualizado: RenglonDeCompra = {
      ...existente,
      // Lo que se pesa no suma de a uno: se escribe cuánto pesó.
      cantidad: deAUno ? cambiarEnUna(existente.cantidad, 1) : existente.cantidad,
      descripcion: existente.descripcion.trim() === '' ? llegada.descripcion : existente.descripcion,
    }
    return { renglones: [actualizado, ...renglones.filter((r) => r.id !== existente.id)], destacado: existente.id }
  }
  const nuevo: RenglonDeCompra = {
    id: idNuevo,
    productoId: llegada.productoId,
    descripcion: llegada.descripcion,
    cantidad: deAUno ? CANTIDAD_AL_ESCANEAR : '',
    precioUnitario: '',
    tasaIva: producto.tasaIva === '0' ? '0' : '19',
    descartado: '',
    enBultos: llegada.enBultos,
    presentacionId: llegada.presentacionId,
    // El impuesto a las bebidas viene de la ficha, igual que el IVA.
    codigoIla: ilaDe(producto),
  }
  // EL PRECIO PARTE EN EL ÚLTIMO COSTO (revisión del 28-11-2026, #117), por
  // caja si viene en caja: partía en $0 y había que escribirlo siempre, aunque
  // el proveedor cobrara lo mismo de la vez pasada. Si cambió, se corrige.
  const ultimoCosto = tipoDocumento === undefined ? null : costoDeReferencia(nuevo, producto, tipoDocumento)
  const conPrecio = ultimoCosto === null ? nuevo : { ...nuevo, precioUnitario: String(ultimoCosto) }
  return { renglones: [conPrecio, ...renglones], destacado: idNuevo }
}

/**
 * EL − Y EL + DEL RENGLÓN: de a uno. Vacío cuenta como cero, y nunca baja de
 * uno (para sacar el renglón está "Quitar"). Lo que venía con decimales (2,5
 * kilos) los conserva.
 */
export function cambiarEnUna(cantidad: string, delta: 1 | -1): string {
  const actual = Number(cantidad)
  const base = cantidad.trim() === '' || !Number.isFinite(actual) ? 0 : actual
  const nueva = Math.round((base + delta) * 1000) / 1000
  if (delta < 0 && nueva < 1) return cantidad
  return String(nueva)
}

/** Si el − hace algo: con uno o menos, no. */
export function sePuedeRestarUna(cantidad: string): boolean {
  const n = Number(cantidad)
  return cantidad.trim() !== '' && Number.isFinite(n) && n - 1 >= 1
}

/** Lo que suma el renglón, como lo suma el servidor (redondeado al peso), o null si falta un número. */
export function subtotalDelRenglon(r: Pick<RenglonDeCompra, 'cantidad' | 'precioUnitario'>): number | null {
  if (r.cantidad.trim() === '' || r.precioUnitario.trim() === '') return null
  const cantidad = Number(r.cantidad.replace(',', '.'))
  const precio = Number(r.precioUnitario.replace(',', '.'))
  if (!Number.isFinite(cantidad) || !Number.isFinite(precio)) return null
  return Math.round(cantidad * precio)
}

/** El renglón está para mandarse: con producto, con cuántos (más que cero) y con precio. */
export function renglonListo(r: Pick<RenglonDeCompra, 'productoId' | 'cantidad' | 'precioUnitario'>): boolean {
  return r.productoId !== '' && Number(r.cantidad.replace(',', '.')) > 0 && r.precioUnitario !== ''
}

// ---------- Cómo viene ----------

/** "Saco de 25 kg": cómo se compra con el servidor de antes, o null. */
function bultoDeAntes(producto: ProductoDeLaCompra): string | null {
  // Con presentaciones, la elección es la lista y no esta marca.
  if (producto.presentaciones !== undefined && producto.presentaciones !== null) return null
  const texto = producto.presentacion ?? null
  return texto !== null && texto.trim() !== '' ? texto.trim() : null
}

/** "2,5" y no "2.5". */
function numeroParaLeer(n: number): string {
  return String(n).replace('.', ',')
}

/** "Caja de 24": el nombre, y lo que trae si el nombre no lo dice. */
function nombreDeLaPresentacion(p: Pick<Presentacion, 'nombre' | 'equivalencia'>): string {
  const trae = numeroParaLeer(p.equivalencia)
  return p.nombre.includes(trae) ? p.nombre : `${p.nombre} de ${trae}`
}

/** Cómo se dice la unidad suelta del producto. */
function unidadSuelta(producto: ProductoDeLaCompra): string {
  return seCuentaDeAUno(producto) ? 'Unidad' : `Por ${producto.unidad.trim()}`
}

export interface OpcionDeComoViene {
  valor: string
  texto: string
  /** Cuánto de la unidad base trae una. */
  trae: number
}

/**
 * LO QUE SE OFRECE EN "CÓMO VIENE": suelta, y cada presentación de compra (el
 * pack, la caja). La que trae el renglón se ofrece aunque no esté marcada para
 * comprar: si se escaneó el código del six-pack, el renglón nace en six-pack y
 * el selector tiene que poder decirlo.
 */
export function opcionesDeComoViene(producto: ProductoDeLaCompra, presentacionActual = ''): OpcionDeComoViene[] {
  const opciones: OpcionDeComoViene[] = [{ valor: '', texto: unidadSuelta(producto), trae: 1 }]
  const deCompra = presentacionesParaComprar(producto)
  const actual = presentacionVigente(producto, presentacionActual)
  const todas = actual !== undefined && !deCompra.some((p) => p.id === actual.id) ? [...deCompra, actual] : deCompra
  for (const p of todas) opciones.push({ valor: p.id, texto: nombreDeLaPresentacion(p), trae: p.equivalencia })
  const bulto = bultoDeAntes(producto)
  if (bulto !== null) opciones.push({ valor: COMO_VIENE_EN_BULTOS, texto: bulto, trae: producto.unidadesPorBulto ?? 1 })
  return opciones
}

/** El valor del selector "Cómo viene" para el renglón. */
export function comoVieneDelRenglon(r: Pick<RenglonDeCompra, 'presentacionId' | 'enBultos'>): string {
  if (r.presentacionId !== '') return r.presentacionId
  return r.enBultos ? COMO_VIENE_EN_BULTOS : ''
}

/** Lo que cambia en el renglón al elegir otra forma en "Cómo viene". */
export function cambiosDeComoViene(valor: string): Pick<RenglonDeCompra, 'presentacionId' | 'enBultos'> {
  if (valor === COMO_VIENE_EN_BULTOS) return { presentacionId: '', enBultos: true }
  return { presentacionId: valor, enBultos: false }
}

/** Cuánto de la unidad base trae una de lo que dice el renglón: 24 si es la caja de 24. */
export function cuantoTraeUna(r: Pick<RenglonDeCompra, 'presentacionId' | 'enBultos'>, producto: ProductoDeLaCompra): number {
  const valor = comoVieneDelRenglon(r)
  return opcionesDeComoViene(producto, r.presentacionId).find((o) => o.valor === valor)?.trae ?? 1
}

// ---------- La línea chica debajo del nombre ----------

export interface LineaDelRenglon {
  texto: string
  /** `peligro`, en rojo: el precio no parece una alza sino un cero de más o de menos. */
  tono: 'gris' | 'alerta' | 'peligro'
}

/**
 * LO QUE TE COSTÓ HASTA HOY, en lo que pide el renglón (por caja, si viene en
 * caja) y en los mismos términos del papel: con factura el precio va neto y el
 * impuesto a las bebidas se suma aparte, así que se le saca al costo para
 * compararlo con lo que se escribe. Null si el producto todavía no tiene costo.
 *
 * Es el costo del producto (el promedio de lo que fue entrando), no el precio
 * exacto de la última factura: el servidor no lo guarda por proveedor.
 */
export function costoDeReferencia(
  r: Pick<RenglonDeCompra, 'presentacionId' | 'enBultos' | 'codigoIla'>,
  producto: ProductoDeLaCompra,
  tipoDocumento: string,
): number | null {
  const costo = producto.costo
  if (costo === null || costo === undefined || !(costo > 0)) return null
  // Sin factura el impuesto ya viene adentro del precio, igual que en el costo.
  const factor = llevaIvaAparte(tipoDocumento) && r.codigoIla !== null ? 1 + DECIMAS_DE_TASA_ILA[r.codigoIla] / 1000 : 1
  return Math.round((costo * cuantoTraeUna(r, producto)) / factor)
}

/** Menos de esto no es "cambió": es el redondeo del impuesto o del promedio. */
const DIFERENCIA_QUE_SE_AVISA = 0.01

/**
 * CUÁNDO EL PRECIO YA NO ES UNA ALZA SINO UN DEDO QUE SE RESBALÓ.
 *
 * Un proveedor sube un 10 o un 30 %; no cobra el doble de un día para otro.
 * Más del doble de lo de siempre es casi siempre un cero de más ($28.000 por
 * un vino de $2.800), y menos de un tercio, uno de menos. Con el mismo aviso
 * ámbar de una alza normal pasaba de largo: la deuda con el proveedor y el
 * margen de todos los reportes quedaban inflados.
 */
const VECES_ARRIBA_QUE_ES_RARO = 2
const VECES_ABAJO_QUE_ES_RARO = 3

export interface PrecioRaro {
  /** Cuántas veces lo de siempre (o cuántas veces menos), siempre mayor que 1. */
  veces: number
  sentido: 'mas' | 'menos'
  precio: number
  referencia: number
}

/** El precio escrito en número, o null si no hay uno que comparar. */
function precioEscrito(r: Pick<RenglonDeCompra, 'precioUnitario'>): number | null {
  const precio = r.precioUnitario.trim() === '' ? null : Number(r.precioUnitario)
  return precio !== null && Number.isFinite(precio) && precio > 0 ? precio : null
}

/** El renglón cuyo precio es más del doble o menos de un tercio de tu costo de hoy. */
export function precioRaro(
  r: Pick<RenglonDeCompra, 'precioUnitario' | 'presentacionId' | 'enBultos' | 'codigoIla'>,
  producto: ProductoDeLaCompra,
  tipoDocumento: string,
): PrecioRaro | null {
  const referencia = costoDeReferencia(r, producto, tipoDocumento)
  const precio = precioEscrito(r)
  if (referencia === null || precio === null) return null
  if (precio > referencia * VECES_ARRIBA_QUE_ES_RARO) return { veces: precio / referencia, sentido: 'mas', precio, referencia }
  if (precio * VECES_ABAJO_QUE_ES_RARO < referencia) return { veces: referencia / precio, sentido: 'menos', precio, referencia }
  return null
}

/** "10", "2,5": entero desde 10, con un decimal más abajo (2,04 veces se dice 2). */
export function vecesEnPalabras(veces: number): string {
  if (veces >= 10) return String(Math.round(veces))
  return (Math.round(veces * 10) / 10).toString().replace('.', ',')
}

/** "10 veces lo de siempre", "10 veces menos que lo de siempre". */
function cuantoDeLoDeSiempre(raro: PrecioRaro): string {
  const veces = vecesEnPalabras(raro.veces)
  return raro.sentido === 'mas' ? `${veces} veces lo de siempre` : `${veces} veces menos que lo de siempre`
}

/** La línea roja del renglón: con los números, para que se vea el cero de más. */
export function textoDelPrecioRaro(raro: PrecioRaro): string {
  return `${cuantoDeLoDeSiempre(raro)} (${clp(raro.referencia)}): ¿está bien?`
}

/**
 * LA PREGUNTA AL ANOTAR, UNA SOLA VEZ, CON TODAS LAS LÍNEAS RARAS.
 *
 * El aviso del renglón se puede no ver con veinte renglones en pantalla; el
 * botón de anotar es el último momento antes de que la deuda quede escrita.
 * null si no hay nada raro: se anota sin preguntar.
 */
export function preguntaPorPreciosRaros(
  renglones: readonly RenglonDeCompra[],
  productoDe: (id: string) => ProductoDeLaCompra | undefined,
  tipoDocumento: string,
): string | null {
  const lineas: string[] = []
  for (const r of renglones) {
    const producto = productoDe(r.productoId)
    if (producto === undefined) continue
    const raro = precioRaro(r, producto, tipoDocumento)
    if (raro !== null) lineas.push(`${producto.nombre} a ${clp(raro.precio)}, ${cuantoDeLoDeSiempre(raro)}.`)
  }
  if (lineas.length === 0) return null
  return [...lineas, '¿Anotar igual?'].join('\n')
}

/**
 * LA LÍNEA CHICA DEBAJO DEL NOMBRE: lo más útil que hay que decir del renglón.
 *
 * 1. El precio escrito se aleja de lo que te venía costando: se avisa, en
 *    ámbar si sube, y en rojo con los números si es más del doble o menos de
 *    un tercio (`precioRaro`). Es el momento de reclamarle al proveedor o de subir el
 *    precio de venta, no a fin de mes.
 * 2. Cómo viene escrito en la factura, si no es el nombre de tu catálogo: así
 *    se ve que la memoria del proveedor eligió bien.
 * 3. Tu costo de hoy, como referencia para escribir el precio.
 */
export function lineaDelRenglon(
  r: RenglonDeCompra,
  producto: ProductoDeLaCompra,
  tipoDocumento: string,
): LineaDelRenglon | null {
  const referencia = costoDeReferencia(r, producto, tipoDocumento)
  const precio = precioEscrito(r)
  const raro = precioRaro(r, producto, tipoDocumento)
  if (raro !== null) return { texto: textoDelPrecioRaro(raro), tono: 'peligro' }
  if (referencia !== null && precio !== null) {
    const diferencia = (precio - referencia) / referencia
    if (Math.abs(diferencia) >= DIFERENCIA_QUE_SE_AVISA && Math.abs(precio - referencia) >= 1) {
      return diferencia > 0
        ? { texto: `Más caro que tu costo de hoy: ${clp(referencia)}`, tono: 'alerta' }
        : { texto: `Más barato que tu costo de hoy: ${clp(referencia)}`, tono: 'gris' }
    }
  }
  const descripcion = r.descripcion.trim()
  if (descripcion !== '' && paraComparar(descripcion) !== paraComparar(producto.nombre)) {
    return { texto: `En la factura: ${descripcion}`, tono: 'gris' }
  }
  if (referencia !== null) return { texto: `Tu costo de hoy: ${clp(referencia)}`, tono: 'gris' }
  return null
}

// ---------- Lo que se manda ----------

/**
 * LOS RENGLONES COMO LOS ESPERA EL SERVIDOR.
 *
 * El texto de la factura, si se escribió; si no, el nombre del producto (lo
 * mismo que hacía el formulario de antes al elegirlo). La caja elegida viaja
 * como presentación y el servidor hace la cuenta (diez cajas de 24 son 240).
 */
export function articulosParaRegistrar(
  renglones: readonly RenglonDeCompra[],
  productos: readonly Pick<ProductoDeLaCompra, 'id' | 'nombre'>[],
  tipoDocumento: string,
): ArticuloCompraInput[] {
  // Los renglones van en el orden en que se escanearon, como vienen en la caja:
  // la pantalla los muestra al revés (lo último arriba).
  return [...renglones].reverse().map((r) => {
    const nombre = productos.find((p) => p.id === r.productoId)?.nombre ?? ''
    const descripcion = r.descripcion.trim() !== '' ? r.descripcion.trim() : nombre.trim() !== '' ? nombre : 'Mercadería'
    return {
      productoId: r.productoId,
      descripcion,
      cantidad: Number(r.cantidad.replace(',', '.')),
      precioUnitario: Math.round(Number(r.precioUnitario.replace(',', '.'))),
      tasaIva: r.tasaIva,
      descartado: r.descartado === '' ? undefined : Number(r.descartado.replace(',', '.')),
      enBultos: r.enBultos || r.presentacionId !== '',
      ...(r.presentacionId !== '' ? { presentacionId: r.presentacionId } : {}),
      // Solo con factura (o su nota): con boleta el impuesto ya viene adentro del precio.
      codigoIla: llevaIvaAparte(tipoDocumento) ? r.codigoIla : null,
    }
  })
}

/**
 * QUÉ FALTA PARA PODER ANOTAR, dicho en palabras, o null si está todo.
 *
 * El botón apagado sin decir por qué es lo que hace que una persona de 60 años
 * crea que el sistema se colgó.
 */
/**
 * QUÉ PROVEEDOR VIENE ELEGIDO AL ABRIR LA COMPRA.
 *
 * Venía el primero de la lista: el que escaneaba la leche de Lácteos del
 * Biobío y no miraba el campo dejaba la compra y la deuda a nombre de
 * Comercial Del Sur, y al pagarle al de verdad la factura no aparecía. Ahora
 * viene vacío, y `loQueFaltaParaAnotar` no deja anotar hasta que se elija.
 * Solo si ya se sabe de quién es (se abrió mirando las compras de un
 * proveedor) viene ese, y únicamente si sigue en la lista.
 */
export function proveedorAlAbrir(input: {
  proveedores: readonly { id: string }[]
  /** El proveedor que ya se sabe, o '' si no se sabe. */
  conocido?: string | null
}): string {
  const conocido = input.conocido ?? ''
  return conocido !== '' && input.proveedores.some((p) => p.id === conocido) ? conocido : ''
}

export function loQueFaltaParaAnotar(input: {
  proveedorId: string
  tipoDocumento: string
  numeroDocumento: string
  fechaDelPapel: string
  facturaReferenciaId: string
  renglones: readonly RenglonDeCompra[]
}): string | null {
  const esNota = input.tipoDocumento === 'nota_credito'
  if (input.proveedorId === '') return 'Elige el proveedor.'
  if (input.fechaDelPapel.trim() === '') return 'Pon la fecha del papel.'
  if (input.renglones.length === 0) return 'Escanea o escribe lo que llegó.'
  if (llevaIvaAparte(input.tipoDocumento) && input.numeroDocumento.trim() === '') {
    return esNota ? 'Escribe el número de la nota de crédito.' : 'Escribe el número de la factura.'
  }
  if (esNota && input.facturaReferenciaId === '') return 'Elige qué factura corrige la nota.'
  const sinCantidad = input.renglones.filter((r) => !(Number(r.cantidad.replace(',', '.')) > 0)).length
  if (sinCantidad > 0) return sinCantidad === 1 ? 'Falta cuántos llegaron en un renglón.' : `Falta cuántos llegaron en ${sinCantidad} renglones.`
  const sinPrecio = input.renglones.filter((r) => r.precioUnitario === '').length
  if (sinPrecio > 0) return sinPrecio === 1 ? 'Falta el precio de un renglón.' : `Falta el precio de ${sinPrecio} renglones.`
  return null
}

/**
 * EL PROVEEDOR QUE SE CREA AL ANOTAR LA COMPRA (revisión del 28-11-2026, #117).
 * "Anotar compra" no andaba sin un proveedor creado, y el texto no llevaba a
 * Proveedores: ahora se crea ahí mismo, con el nombre y, si se sabe, el RUT.
 * Lo que falta en palabras, o `null` si se puede crear.
 */
export function faltaParaCrearElProveedor(nombre: string, rut: string): string | null {
  if (nombre.trim() === '') return 'Escribe el nombre del proveedor.'
  if (rut.trim() !== '' && !rutValido(rut)) return 'Revisa el RUT: el dígito verificador no calza. Si no lo sabes, déjalo vacío.'
  return null
}

