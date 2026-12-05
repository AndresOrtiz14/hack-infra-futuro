import { useAuth } from './auth'

/**
 * El tenant puede renombrar los sustantivos del sistema desde su configuración
 * (una botillería cuenta "botellas", no "unidades"; una distribuidora emite
 * "guías", no "remitos"). El dato ya venía en `/configuracion` pero no se usaba
 * en ninguna pantalla.
 *
 * REGLA IMPORTANTE: esto renombra sustantivos **genéricos del negocio**, nunca
 * los documentos con nombre legal. "Boleta", "Factura", "Nota de crédito" y
 * "Guía de despacho electrónica (DTE 52)" son tipos de documento definidos por
 * el SII: si el tenant llama "Factura" a sus ventas, el menú puede decir "Mis
 * facturas", pero el selector boleta/factura del POS **no se toca**, porque ahí
 * la palabra significa otra cosa.
 */

const SIN_TILDE: Readonly<Record<string, string>> = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', Á: 'A', É: 'E', Í: 'I', Ó: 'O', Ú: 'U' }

/**
 * Plural español simple: vocal → +s, consonante → +es.
 *
 * LAS AGUDAS EN -N O -S PIERDEN LA TILDE AL CRECER: "Cajón" da "Cajones" y
 * "Porción" da "Porciones", no "Cajónes" ni "Porciónes", que es lo que salía en
 * el menú de los negocios que cuentan por cajón. Al sumar la sílaba el acento
 * cae solo donde estaba, así que la tilde sobra (también "Almacén" →
 * "Almacenes", "Inglés" → "Ingleses").
 */
function pluralPalabra(palabra: string): string {
  if (!palabra) return palabra
  if (/[aeiouáéíóú]$/i.test(palabra)) return `${palabra}s`
  const aguda = /([áéíóú])([ns])$/i.exec(palabra)
  if (aguda) return `${palabra.slice(0, -2)}${SIN_TILDE[aguda[1]]}${aguda[2]}es`
  return `${palabra}es`
}

/**
 * Plural del término completo. En los compuestos con preposición el plural va
 * en el **sustantivo principal**, no en la última palabra: "guía de despacho" →
 * "guías de despacho" (no "guía de despachos"), "orden de compra" → "órdenes de
 * compra". Por eso se pluraliza la primera palabra y el resto queda igual.
 *
 * Limitación conocida: no mueve tildes ("orden" → "ordenes", sin la tilde que
 * pide "órdenes"). Si aparece un término así, se corrige a mano en la config.
 */
export function plural(termino: string): string {
  if (!termino) return termino
  const palabras = termino.trim().split(/\s+/)
  if (palabras.length === 1) return pluralPalabra(palabras[0])
  return [pluralPalabra(palabras[0]), ...palabras.slice(1)].join(' ')
}

function minuscula(palabra: string): string {
  return palabra.charAt(0).toLowerCase() + palabra.slice(1)
}

function mayuscula(palabra: string): string {
  return palabra.charAt(0).toUpperCase() + palabra.slice(1)
}

export interface Termino {
  /** "Producto" */
  singular: string
  /** "Productos" */
  plural: string
  /** "producto" — para el medio de una frase. */
  min: string
  /** "productos" */
  pluralMin: string
}

function termino(valor: string | undefined, porDefecto: string): Termino {
  const base = mayuscula((valor ?? porDefecto).trim() || porDefecto)
  return {
    singular: base,
    plural: plural(base),
    min: minuscula(base),
    pluralMin: minuscula(plural(base)),
  }
}

export interface Terminos {
  venta: Termino
  cliente: Termino
  producto: Termino
  unidad: Termino
  remito: Termino
}

/**
 * Los términos cuando el negocio no configuró ninguno. Exportados para poder
 * armar el menú fuera de un componente, que es lo que hace el test que cruza
 * menú, router y permisos.
 */
export const TERMINOS_POR_DEFECTO: Terminos = {
  venta: termino(undefined, 'Venta'),
  cliente: termino(undefined, 'Cliente'),
  producto: termino(undefined, 'Producto'),
  unidad: termino(undefined, 'Unidad'),
  remito: termino(undefined, 'Guía de despacho'),
}

/**
 * Los términos del tenant activo, con los mismos valores por defecto que usa el
 * backend cuando el rubro no define nada. Mientras la configuración carga
 * devuelve los defaults, así que ninguna pantalla parpadea con el texto vacío.
 */
export function useTerminos(): Terminos {
  const { config } = useAuth()
  const t = config?.terminologia
  return {
    venta: termino(t?.terminoVenta, 'Venta'),
    cliente: termino(t?.terminoCliente, 'Cliente'),
    producto: termino(t?.terminoProducto, 'Producto'),
    unidad: termino(t?.terminoUnidad, 'Unidad'),
    remito: termino(t?.terminoRemito, 'Guía de despacho'),
  }
}
