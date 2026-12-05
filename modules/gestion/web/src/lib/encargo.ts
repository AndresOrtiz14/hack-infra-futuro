import { leerCantidad, leerPesos } from './numero-escrito'
import type { DocumentoDeVenta } from './documento-de-venta'


/**
 * QUIÉN VIENE A BUSCAR EL ENCARGO.
 *
 * La torta del sábado se toma por teléfono, y el formulario solo dejaba elegir
 * entre los clientes ya cargados, que en la panadería es casi siempre uno solo:
 * "Consumidor Final". Todos los encargos quedaban a su nombre y el sábado no se
 * sabía de quién era cada torta ni a quién llamar. Ahora se anota el nombre y el
 * teléfono al tomarlo, y la lista los muestra.
 */

/** El valor del selector cuando la persona es nueva y se escribe a mano. */
export const CLIENTE_NUEVO = ''

export interface ClienteParaElegir {
  id: string
  nombre: string
  telefono: string | null
  esConsumidorFinal: boolean
}

/**
 * Los que se ofrecen en el selector: sin "Consumidor Final", que para un
 * encargo no sirve (no se le puede llamar ni se sabe de quién es).
 */
export function clientesParaEncargo<T extends ClienteParaElegir>(clientes: readonly T[]): T[] {
  return clientes.filter((c) => !c.esConsumidorFinal)
}

/** Si ya se puede tomar: el cliente elegido, o el nombre del nuevo escrito. */
export function tieneQuienRetira(clienteId: string, nombreNuevo: string): boolean {
  return clienteId !== CLIENTE_NUEVO || nombreNuevo.trim() !== ''
}

/** Cómo se lee en la lista: "Sofía Pérez · 9 8765 4321", o solo el nombre. */
export function quienRetira(cliente: ClienteParaElegir | undefined): { nombre: string; telefono: string | null } {
  if (cliente === undefined) return { nombre: 'Cliente', telefono: null }
  const telefono = (cliente.telefono ?? '').trim()
  return { nombre: cliente.nombre, telefono: telefono === '' ? null : telefono }
}

/**
 * LO QUE SE ESCRIBIÓ EN CADA RENGLÓN DEL ENCARGO, leído como se escribe en
 * Chile. Antes se leía con `Number()`: "15.000" de una torta quedaba en $15, y
 * "0,5" kilos dejaba el botón apagado sin decir por qué. Los campos ya son de
 * plata y de cantidad (`CampoPesos`, `CampoCantidad`), y esto lee igual el
 * texto a mano que el valor que entregan ellos.
 */
export interface RenglonEscrito {
  productoId: string
  /** "Cómo lo quiere": lo que se escribe a mano. Ya no se llena con el nombre del producto (#166). */
  descripcion: string
  cantidad: string
  precioUnitario: string
  /** El nombre del producto elegido, si se eligió uno del catálogo. */
  nombreDelProducto?: string
}

function cantidadDe(r: RenglonEscrito): number {
  return leerCantidad(r.cantidad) ?? 0
}

function precioDe(r: RenglonEscrito): number {
  return leerPesos(r.precioUnitario) ?? 0
}

/**
 * QUÉ DICE EL RENGLÓN (#166 de la lista del 29-11). "Cómo lo quiere" se
 * llenaba con el nombre del producto, y la cajera tenía que borrarlo para
 * escribir "sin nueces". Ahora el campo queda para eso, y el renglón dice el
 * producto y, si se escribió, cómo lo quiere: "Torta mil hojas, sin nueces".
 */
function textoDelRenglon(r: RenglonEscrito): string {
  const nombre = (r.nombreDelProducto ?? '').trim()
  const como = r.descripcion.trim()
  if (nombre !== '' && como !== '' && como !== nombre) return `${nombre}, ${como}`
  return como !== '' ? como : nombre
}

/** Un renglón que sirve: dice qué es, cuántos y a cuánto. */
function renglonCompleto(r: RenglonEscrito): boolean {
  return textoDelRenglon(r) !== '' && cantidadDe(r) > 0 && precioDe(r) > 0
}

/** Lo que vale el encargo entero, en pesos. */
export function totalDelEncargo(renglones: readonly RenglonEscrito[]): number {
  return Math.round(renglones.reduce((suma, r) => suma + cantidadDe(r) * precioDe(r), 0))
}

/** Si ya se puede tomar: al menos un renglón completo. */
export function hayAlgoEncargado(renglones: readonly RenglonEscrito[]): boolean {
  return renglones.some(renglonCompleto)
}

/** Los renglones como los recibe el servidor: solo los completos, en números. */
export function itemsDelEncargo(renglones: readonly RenglonEscrito[]): Array<{
  productoId: string | null
  descripcion: string
  cantidad: number
  precioUnitario: number
}> {
  return renglones.filter(renglonCompleto).map((r) => ({
    productoId: r.productoId === '' ? null : r.productoId,
    descripcion: textoDelRenglon(r),
    cantidad: cantidadDe(r),
    precioUnitario: precioDe(r),
  }))
}

/**
 * LOS RENGLONES DE UN ENCARGO YA TOMADO, como se escriben (29-11-2026): para
 * corregirlo con los mismos campos con que se tomó. La cantidad va con coma
 * ("0,5" es medio kilo) y el precio en pesos sin puntos.
 */
export function renglonesDelEncargo(
  items: ReadonlyArray<{ productoId: string | null; descripcion: string; cantidad: number; precioUnitario: number }>,
): RenglonEscrito[] {
  return items.map((i) => ({
    productoId: i.productoId ?? '',
    descripcion: i.descripcion,
    cantidad: String(i.cantidad).replace('.', ','),
    precioUnitario: String(Math.round(i.precioUnitario)),
  }))
}

/**
 * Si el encargo corregido se puede guardar: algo encargado, y que no valga
 * menos que el abono que ya dejó (esa plata ya entró a la caja).
 */
export function porQueNoSeCorrige(renglones: readonly RenglonEscrito[], senia: number): string | null {
  if (!hayAlgoEncargado(renglones)) return 'Anota al menos una cosa encargada.'
  const total = totalDelEncargo(renglones)
  if (total < senia) return 'Ya dejó un abono más grande que lo que vale así el encargo. Revisa la cantidad o el precio.'
  return null
}

/** Los pesos de un campo de plata, o cero si está vacío. */
export function pesosDe(texto: string): number {
  return leerPesos(texto) ?? 0
}

/**
 * "¿LE DEVOLVISTE EL ABONO?" al anular (24-10-2026): qué se manda, qué se le
 * dice al comerciante y si ya se puede anular. Con abono, hay que elegir: si se
 * lo devolvió, sale de la caja sola; si no, queda como plata que entró.
 *
 * Si se lo devolvió (revisión del 24-10):
 *  - la parte que no se sabe con qué entró (los encargos de antes del 23-10)
 *    se devuelve con el medio que se elija, y no siempre en efectivo;
 *  - devolver saca plata de la caja: quien no es administrador escribe la
 *    clave de uno, como en todo lo que saca plata.
 */
export function anulacionDelEncargo(
  abono: number,
  devolvio: boolean | null,
  clp: (n: number) => string,
  devolucion: { abonoSinMedio?: number; medioPago?: string; esAdmin?: boolean; clave?: string } = {},
): {
  puedeAnular: boolean
  decision: { devolverAbono: boolean; medioPago?: string; clave?: string } | undefined
  mensaje: string
  /** Hay que preguntar con qué se devuelve la parte sin medio. */
  preguntaElMedio: boolean
  /** Hay que pedir la clave de un administrador. */
  pideClave: boolean
} {
  const nada = { preguntaElMedio: false, pideClave: false }
  if (abono <= 0) return { puedeAnular: true, decision: undefined, mensaje: 'Encargo anulado', ...nada }
  if (devolvio === null) return { puedeAnular: false, decision: undefined, mensaje: '', ...nada }
  const preguntaElMedio = devolvio && (devolucion.abonoSinMedio ?? 0) > 0
  const pideClave = devolvio && devolucion.esAdmin !== true
  const clave = (devolucion.clave ?? '').trim()
  return {
    puedeAnular: !pideClave || clave !== '',
    decision: {
      devolverAbono: devolvio,
      ...(preguntaElMedio ? { medioPago: devolucion.medioPago ?? 'efectivo' } : {}),
      ...(pideClave ? { clave } : {}),
    },
    preguntaElMedio,
    pideClave,
    mensaje: devolvio
      ? `Encargo anulado. El abono de ${clp(abono)} salió de la caja.`
      : `Encargo anulado. Te quedaste con el abono de ${clp(abono)}.`,
  }
}

/**
 * EL ABONO QUE SOBRÓ AL ENTREGAR (24-10-2026): una promoción dejó la venta más
 * barata que lo que ya había abonado. La diferencia salió de la caja para
 * devolvérsela; se le dice al comerciante cuánto, para que no se le olvide.
 */
export function avisoDelRetiro(sobrante: number | undefined, clp: (n: number) => string): string {
  if (sobrante === undefined || sobrante <= 0) return 'Encargo entregado'
  return `Encargo entregado. El abono era más que la venta: devuélvele ${clp(sobrante)} al cliente, ya salieron de la caja.`
}

/**
 * CON QUÉ DOCUMENTO SALE EL RETIRO (revisión del 28-11-2026), con la regla del
 * mostrador (`documento-de-venta`). Antes arrancaba siempre en "Boleta": con el
 * SII apagado salía una "boleta sin folio" que el libro del contador mostraba
 * como documento del SII. Sin SII, lo único que hay es el comprobante interno.
 *
 * CON SII, EL INTERNO PIDE CLAVE (H8 de la revisión del 03-12-2026). El
 * hallazgo D del 30-11 lo había sacado: era vender sin boleta y sin rastro.
 * Pero así no había manera de entregar un encargo sin boleta, ni con clave.
 * Ahora vuelve como en Vender: lo autoriza un administrador con su clave
 * (`POST /mostrador/autorizar-interno`), y el servidor gasta esa autorización
 * en este encargo. El administrador conectado no escribe su propia clave (H11).
 */
export function documentosDelRetiro(emiteConSii: boolean): DocumentoDeVenta[] {
  return emiteConSii ? ['boleta', 'factura', 'ticket'] : ['ticket']
}

/** Quién entrega y con qué autorización, para decidir si el interno pasa. */
export interface PermisoParaElInterno {
  /** La sesión es de un administrador: no escribe su propia clave. */
  esAdmin: boolean
  /** La que devolvió `POST /mostrador/autorizar-interno`, o null. */
  autorizacion: string | null
}

/** Con SII, el interno solo pasa con la autorización en la mano o con sesión de administrador. */
function internoAutorizado(permiso: PermisoParaElInterno): boolean {
  return permiso.esAdmin || permiso.autorizacion !== null
}

/**
 * El que se manda al entregar: el elegido; sin SII el interno aunque la
 * ventana haya quedado con otro (el SII se apagó con ella abierta); y con SII
 * el interno solo si un administrador lo autorizó o lo entrega él mismo. Si no,
 * boleta: nunca sale sin boleta por descuido.
 */
export function documentoDelRetiro(
  elegido: DocumentoDeVenta,
  emiteConSii: boolean,
  permiso: PermisoParaElInterno = { esAdmin: false, autorizacion: null },
): DocumentoDeVenta {
  if (!emiteConSii) return 'ticket'
  if (elegido === 'ticket' && !internoAutorizado(permiso)) return 'boleta'
  return elegido
}

/** ¿Elegir este documento pide la clave? Solo el interno con SII, sin sesión de administrador ni autorización. */
export function pideClaveParaEntregarSinBoleta(
  documento: DocumentoDeVenta,
  emiteConSii: boolean,
  permiso: PermisoParaElInterno,
): boolean {
  return documento === 'ticket' && emiteConSii && !internoAutorizado(permiso)
}

/** Cómo se llama cada documento en el selector del retiro. */
export function nombreDelDocumentoDelRetiro(documento: DocumentoDeVenta, esAdmin: boolean): string {
  if (documento === 'boleta') return 'Boleta'
  if (documento === 'factura') return 'Factura'
  return esAdmin ? 'Comprobante interno' : 'Comprobante interno (pide clave)'
}

/** Lo que dice debajo del selector con el interno elegido, en un negocio que emite. */
export const AVISO_ENTREGA_SIN_BOLETA = 'Esta entrega sale sin boleta y no se informa al SII'

/**
 * Lo que se manda al servidor: el documento, y si es interno con una
 * autorización en la mano, esa autorización (se gasta en este encargo).
 */
export function cuerpoDelRetiro(
  elegido: DocumentoDeVenta,
  emiteConSii: boolean,
  permiso: PermisoParaElInterno,
  medioPago: string,
): { tipoDocumento: DocumentoDeVenta; medioPago: string; autorizacionInternoId?: string } {
  const tipoDocumento = documentoDelRetiro(elegido, emiteConSii, permiso)
  return {
    tipoDocumento,
    medioPago,
    ...(tipoDocumento === 'ticket' && emiteConSii && permiso.autorizacion !== null
      ? { autorizacionInternoId: permiso.autorizacion }
      : {}),
  }
}

/** El código con que el servidor rechaza el interno sin autorización, o con una vencida o ya usada. */
export const CODIGO_INTERNO_SIN_AUTORIZAR = 'INTERNO_SIN_AUTORIZAR'

/**
 * ANULAR UN ENCARGO CUYA BOLETA YA SALIÓ (H2 del 03-12-2026). Un retiro que
 * falló después de emitir deja la boleta emitida; el servidor ya no deja
 * anularlo y pide terminar la entrega.
 */
export const CODIGO_ENCARGO_CON_BOLETA_EMITIDA = 'ENCARGO_CON_BOLETA_EMITIDA'

/** El día siguiente a `hoy` ('AAAA-MM-DD'), sin pasar por UTC. */
export function diaSiguiente(hoy: string): string {
  const [a, m, d] = hoy.split('-').map(Number)
  const f = new Date(a, m - 1, d + 1)
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
}

/**
 * LOS QUE SE RETIRAN MAÑANA (24-10-2026), para tenerlos listos con tiempo: la
 * torta del sábado se empieza el viernes. Es la misma lista que avisa la
 * campana del dueño el día antes.
 */
export function seRetiranManana<T extends { fechaRetiro: string }>(encargos: readonly T[], hoy: string): T[] {
  const manana = diaSiguiente(hoy)
  return encargos.filter((e) => e.fechaRetiro === manana)
}
