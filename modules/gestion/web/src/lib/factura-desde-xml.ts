import type { ComoSePropuso, FacturaLeida, RenglonConfirmado, RenglonLeido } from '../api/proveedores'
import { esCodigoIla, rotuloIla } from './impuesto-a-las-bebidas'

/**
 * LA FACTURA DEL PROVEEDOR DESDE SU XML, LO QUE DECIDE LA PANTALLA.
 *
 * El servidor ya leyó la factura, cuadró los montos y propuso un producto por
 * renglón. Lo que queda acá es lo que la persona decide: confirmar o cambiar
 * cada producto, decir si venía en cajas y marcar lo que no es mercadería.
 * Vive fuera del componente para poder probarlo.
 */

export interface Eleccion {
  productoId: string
  enBultos: boolean
  /** En qué presentación del producto viene (la caja de 24). Vacío o ausente: la de siempre. */
  presentacionId?: string
  /** No es mercadería: el flete, un servicio. */
  omitir: boolean
  /**
   * Guardar en la ficha del producto el impuesto a las bebidas que trae el
   * renglón, si la ficha no tiene ninguno. Arranca marcado: el XML del
   * proveedor trae el código correcto, y así el catálogo se completa solo.
   */
  guardarIla: boolean
}

/** Lo que propuso el servidor, como punto de partida. */
export function eleccionesIniciales(factura: FacturaLeida): Record<number, Eleccion> {
  const elecciones: Record<number, Eleccion> = {}
  for (const r of factura.renglones) {
    elecciones[r.numero] = {
      productoId: r.propuesta?.productoId ?? '',
      enBultos: r.propuesta?.enBultos ?? false,
      // El código de la caja vino en el XML, o se recordaba de este proveedor.
      ...(r.propuesta?.presentacionId ? { presentacionId: r.propuesta.presentacionId } : {}),
      omitir: false,
      guardarIla: true,
    }
  }
  return elecciones
}

/** Los renglones que todavía no dicen qué producto son. */
export function renglonesQueFaltan(
  factura: FacturaLeida,
  elecciones: Record<number, Eleccion>,
): RenglonLeido[] {
  return factura.renglones.filter((r) => {
    const e = elecciones[r.numero]
    return e === undefined || (!e.omitir && e.productoId === '')
  })
}

/**
 * Qué falta para poder confirmar, dicho en palabras. Null: se puede confirmar.
 * El botón se apaga y este texto dice por qué, en vez de un botón gris mudo.
 */
export function loQueImpideConfirmar(
  factura: FacturaLeida,
  elecciones: Record<number, Eleccion>,
): string | null {
  if (factura.impedimento !== null) return factura.impedimento.mensaje
  const faltan = renglonesQueFaltan(factura, elecciones)
  if (faltan.length === 1) return `Falta elegir el producto de "${faltan[0].nombre}".`
  if (faltan.length > 1) return `Falta elegir el producto de ${faltan.length} renglones.`
  const mercaderia = factura.renglones.filter((r) => !elecciones[r.numero]?.omitir)
  if (mercaderia.length === 0) {
    return 'Ningún renglón es mercadería. Si es un servicio o un flete, regístralo como gasto.'
  }
  return null
}

/** Lo que viaja al servidor: solo qué producto es cada renglón. */
export function renglonesParaCargar(
  factura: FacturaLeida,
  elecciones: Record<number, Eleccion>,
): RenglonConfirmado[] {
  return factura.renglones.map((r) => {
    const e = elecciones[r.numero]
    if (e === undefined || e.omitir) return { numero: r.numero, omitir: true }
    const guardarIla = e.guardarIla && esCodigoIla(r.codigoIla)
    return {
      numero: r.numero,
      productoId: e.productoId,
      enBultos: e.enBultos || (e.presentacionId ?? '') !== '',
      ...((e.presentacionId ?? '') !== '' ? { presentacionId: e.presentacionId } : {}),
      // El código no viaja: lo vuelve a leer el servidor del XML. Y el servidor
      // no pisa el que la ficha ya tenga.
      ...(guardarIla ? { guardarIla: true } : {}),
    }
  })
}

/**
 * QUÉ DECIR DEL IMPUESTO A LAS BEBIDAS DE UN RENGLÓN.
 *
 * - `guardar`: la factura lo cobra y la ficha del producto no lo tiene. Se
 *   propone guardarlo, y desde ahí la compra a mano lo suma sola.
 * - `distinto`: la ficha dice uno y la factura cobra otro. No se pisa (alguien
 *   lo puso a mano por algo), pero se avisa: uno de los dos está mal.
 * - `null`: no hay nada que decir.
 */
export type PropuestaDeIla =
  | { tipo: 'guardar'; texto: string }
  | { tipo: 'distinto'; texto: string }
  | null

export function propuestaDeIla(
  renglon: Pick<RenglonLeido, 'codigoIla'>,
  eleccion: Eleccion | undefined,
  producto: { codigoIla?: string | null } | undefined,
): PropuestaDeIla {
  if (!esCodigoIla(renglon.codigoIla) || eleccion === undefined || eleccion.omitir || producto === undefined) {
    return null
  }
  const enLaFicha = producto.codigoIla ?? null
  if (enLaFicha === null) {
    return {
      tipo: 'guardar',
      texto: `Este producto paga impuesto a las bebidas (${rotuloIla(renglon.codigoIla)}). ¿Guardarlo en su ficha?`,
    }
  }
  if (enLaFicha !== renglon.codigoIla && esCodigoIla(enLaFicha)) {
    return {
      tipo: 'distinto',
      texto: `Tu ficha dice ${rotuloIla(enLaFicha)} y esta factura cobra ${rotuloIla(renglon.codigoIla)}. Revisa cuál está bien; la ficha no se cambia sola.`,
    }
  }
  return null
}

/**
 * Cómo se llegó a la propuesta, para que la persona sepa cuánto mirarla. Lo
 * del código de barras es seguro; lo parecido hay que revisarlo.
 */
export function comoSeReconocio(
  por: ComoSePropuso | undefined,
): { texto: string; tono: 'green' | 'amber' } | null {
  switch (por) {
    case 'codigo_de_barras':
      return { texto: 'por código de barras', tono: 'green' }
    case 'memoria':
      return { texto: 'lo recuerda de este proveedor', tono: 'green' }
    case 'sku':
      return { texto: 'por tu SKU', tono: 'green' }
    // El código del proveedor coincide con tu SKU pero el nombre no se parece:
    // puede ser casualidad (revisión del 24-10), así que se mira.
    case 'sku_a_revisar':
      return { texto: 'por tu SKU, revísalo', tono: 'amber' }
    case 'parecido':
      return { texto: 'parecido, revísalo', tono: 'amber' }
    default:
      return null
  }
}

/**
 * EN CAJAS SIN SABER CUÁNTO TRAE LA CAJA. El servidor ignora la marca si el
 * producto no declara su presentación, y entonces dos cajas entran como dos
 * unidades. Mejor decirlo antes que descubrirlo en el inventario.
 */
export function avisoDeCaja(
  eleccion: Eleccion | undefined,
  producto: { unidadesPorBulto?: number | null; presentacion?: string | null } | undefined,
): string | null {
  if (eleccion === undefined || !eleccion.enBultos || eleccion.omitir || producto === undefined) return null
  if (producto.unidadesPorBulto != null && producto.unidadesPorBulto > 0) return null
  return 'Este producto no dice cuántas unidades trae la caja: entraría como unidades sueltas. Decláralo en Productos o desmarca "En cajas".'
}

/** "Caja de 24", para mostrar al lado de la marca de cajas. */
export function textoDeLaCaja(producto: {
  unidadesPorBulto?: number | null
  presentacion?: string | null
}): string | null {
  if (producto.presentacion != null && producto.presentacion.trim() !== '') return producto.presentacion
  if (producto.unidadesPorBulto != null && producto.unidadesPorBulto > 0) {
    return `Caja de ${producto.unidadesPorBulto}`
  }
  return null
}

/**
 * El archivo tal cual, en base64. NO se lee como texto en el navegador: los DTE
 * vienen en ISO-8859-1 y leerlos como UTF-8 rompe las eñes. El servidor los
 * decodifica con la codificación que declaran.
 */
export function enBase64(bytes: Uint8Array): string {
  let binario = ''
  const TROZO = 0x8000
  for (let i = 0; i < bytes.length; i += TROZO) {
    binario += String.fromCharCode(...bytes.subarray(i, i + TROZO))
  }
  return btoa(binario)
}

/** Un archivo que no parece XML, avisado antes de mandarlo. */
export function avisoDelArchivo(nombre: string): string | null {
  const n = nombre.toLowerCase()
  if (n.endsWith('.pdf')) return `${nombre} es el PDF. Sube el XML, que viene en el mismo correo.`
  if (n.endsWith('.zip')) return `${nombre} viene comprimido. Descomprímelo y sube el XML de adentro.`
  return null
}
