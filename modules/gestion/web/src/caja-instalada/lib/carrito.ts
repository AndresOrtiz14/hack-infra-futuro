import type { EtiquetaDeBalanza } from '../../lib/balanza'
import { lineaTotal } from '../../lib/precios'
import { cuantasPresentaciones, renglonDePresentacion } from '../../lib/presentaciones'
import type { RebajaAplicada } from '../../lib/promociones'
import { renglonDeEtiqueta } from '../../lib/balanza'
import { sePesaOMide } from '../../lib/unidades'

/**
 * LA CUENTA QUE SE ESTÁ COBRANDO EN LA CAJA INSTALADA.
 *
 * Todo lo que le pasa a la cuenta (agregar, sumar uno, quitar, rebajar) vive
 * acá, sin React, para poder probarlo: la pantalla solo llama y pinta. Cada
 * función devuelve una cuenta nueva y no toca la que recibe.
 *
 * Las reglas son las del mostrador del sistema, para que una misma venta dé lo
 * mismo en las dos cajas:
 * - lo que se pesa NUNCA se junta con otra pesada del mismo producto: dos
 *   bolsas de plátanos son dos renglones, y sumarlas escondería lo que marcó la
 *   balanza;
 * - lo que va por unidad sí se junta: pasar tres veces la misma leche es un
 *   renglón de 3;
 * - el precio es el de góndola, IVA incluido, y el total sale de
 *   `lineaTotal`, que es el espejo del backend.
 */

export interface PresentacionDelRenglon {
  id: string
  nombre: string
  equivalencia: number
  precioDeVenta: number
}

export interface Renglon {
  /** Id del renglón: el del producto, o uno propio si es una pesada o una presentación. */
  id: string
  productoId: string | null
  descripcion: string
  /** Lo que se lee bajo el nombre ("Lácteos"). */
  categoria: string | null
  /** Precio de góndola por unidad, IVA incluido. */
  precio: number
  tasaIva: '19' | '0'
  cantidad: number
  /** La rebaja A MANO, en pesos sobre el renglón entero. Las promociones van aparte. */
  descuento: number
  /** Lo que sobra al dividir un precio que no da exacto. No es rebaja: no cuenta para el tope. */
  redondeo?: number
  /** 'un', 'kg', 'lt'... */
  unidad: string
  presentacion?: PresentacionDelRenglon
  /** El nombre del producto sin la presentación, para volver a armar "Cristal (2 Six-pack)". */
  nombreDelProducto?: string
  /** El mayor % de rebaja que un administrador ya autorizó (ver `lib/rastro-del-cajero`). */
  porcentajeAutorizado?: number
  autorizacionId?: string
}

/** Lo que la cuenta necesita saber de un producto para sumarlo. */
export interface ProductoParaLaCuenta {
  id: string
  nombre: string
  categoria?: string | null
  precio: number
  tasaIva: '19' | '0'
  unidad?: string | null
}

/** Un id nuevo para un renglón que no se junta con otro. */
export type IdNuevo = () => string

function unidadDe(p: ProductoParaLaCuenta): string {
  return (p.unidad ?? '').trim() || 'un'
}

/** ¿El renglón va por peso o medida? Ese no lleva − y +: la cantidad la dice la balanza. */
export function esGranel(r: Pick<Renglon, 'unidad'>): boolean {
  return sePesaOMide(r.unidad)
}

/**
 * Suma un producto. `precioPara` da el precio de góndola para esa cantidad:
 * con la lista mayorista, llegar a diez baja el precio del renglón entero.
 */
export function agregarProducto(
  cuenta: readonly Renglon[],
  p: ProductoParaLaCuenta,
  cantidad: number,
  precioPara: (cantidad: number) => number,
  idNuevo: IdNuevo,
): { cuenta: Renglon[]; id: string } {
  const unidad = unidadDe(p)
  if (!sePesaOMide(unidad)) {
    const i = cuenta.findIndex((r) => r.id === p.id)
    if (i >= 0) {
      const copia = [...cuenta]
      const sumada = copia[i].cantidad + cantidad
      copia[i] = { ...copia[i], cantidad: sumada, precio: precioPara(sumada) }
      return { cuenta: copia, id: p.id }
    }
  }
  const id = sePesaOMide(unidad) ? `${p.id}-${idNuevo()}` : p.id
  const renglon: Renglon = {
    id,
    productoId: p.id,
    descripcion: p.nombre,
    categoria: p.categoria ?? null,
    precio: precioPara(cantidad),
    tasaIva: p.tasaIva,
    cantidad,
    descuento: 0,
    unidad,
  }
  return { cuenta: [...cuenta, renglon], id }
}

/**
 * El renglón de la etiqueta de la balanza: con el peso adentro son esos kilos
 * al precio por kilo; con el precio adentro se cobra ese total exacto (ver
 * `renglonDeEtiqueta`). Siempre un renglón propio.
 */
export function agregarPesado(
  cuenta: readonly Renglon[],
  p: ProductoParaLaCuenta,
  etiqueta: EtiquetaDeBalanza,
  idNuevo: IdNuevo,
): { cuenta: Renglon[]; id: string } {
  const r = renglonDeEtiqueta(etiqueta, p.precio, sePesaOMide(p.unidad))
  const id = `${p.id}-${idNuevo()}`
  return {
    cuenta: [
      ...cuenta,
      {
        id,
        productoId: p.id,
        descripcion: p.nombre,
        categoria: p.categoria ?? null,
        precio: r.precio,
        tasaIva: p.tasaIva,
        cantidad: r.cantidad,
        descuento: 0,
        ...(r.descuento > 0 ? { redondeo: r.descuento } : {}),
        unidad: r.porPeso ? (p.unidad ?? '').trim() || 'kg' : 'un',
      },
    ],
    id,
  }
}

/** El six-pack o la caja: en unidades base al precio de la presentación. */
export function agregarPresentacion(
  cuenta: readonly Renglon[],
  p: ProductoParaLaCuenta,
  presentacion: PresentacionDelRenglon,
  cuantas: number,
  idNuevo: IdNuevo,
): { cuenta: Renglon[]; id: string } {
  const r = renglonDePresentacion(p.nombre, presentacion, cuantas)
  const id = `${p.id}-${presentacion.id}-${idNuevo()}`
  return {
    cuenta: [
      ...cuenta,
      {
        id,
        productoId: p.id,
        descripcion: r.descripcion,
        categoria: p.categoria ?? null,
        precio: r.precio,
        tasaIva: p.tasaIva,
        cantidad: r.cantidad,
        descuento: 0,
        ...(r.descuento > 0 ? { redondeo: r.descuento } : {}),
        unidad: unidadDe(p),
        presentacion,
        nombreDelProducto: p.nombre,
      },
    ],
    id,
  }
}

/**
 * EL − Y EL + DEL RENGLÓN. Lo que va por unidad suma de a uno; una
 * presentación, de a una presentación. Nunca baja de uno: para sacarlo está la
 * cruz, y que el − lo borrara sin preguntar era perder un renglón por un toque
 * de más. Lo que se pesa no cambia acá.
 */
export function cambiarCantidad(
  cuenta: readonly Renglon[],
  id: string,
  delta: 1 | -1,
  precioPara: (productoId: string, cantidad: number) => number | null,
): Renglon[] {
  return cuenta.map((r) => {
    if (r.id !== id || esGranel(r)) return r
    if (r.presentacion !== undefined) {
      const cuantas = cuantasPresentaciones(r.cantidad, r.presentacion.equivalencia) + delta
      if (cuantas < 1) return r
      const nuevo = renglonDePresentacion(r.nombreDelProducto ?? r.descripcion, r.presentacion, cuantas)
      return {
        ...r,
        cantidad: nuevo.cantidad,
        precio: nuevo.precio,
        descripcion: nuevo.descripcion,
        redondeo: nuevo.descuento > 0 ? nuevo.descuento : undefined,
        descuento: Math.min(r.descuento, Math.max(0, Math.round(nuevo.precio * nuevo.cantidad) - nuevo.descuento)),
      }
    }
    const cantidad = r.cantidad + delta
    if (cantidad < 1) return r
    const precio = (r.productoId !== null ? precioPara(r.productoId, cantidad) : null) ?? r.precio
    // Con menos unidades la rebaja no puede quedar más grande que el renglón.
    return { ...r, cantidad, precio, descuento: Math.min(r.descuento, Math.round(precio * cantidad) - (r.redondeo ?? 0)) }
  })
}

export function quitar(cuenta: readonly Renglon[], id: string): Renglon[] {
  return cuenta.filter((r) => r.id !== id)
}

/** La rebaja a mano en pesos sobre el renglón: nunca negativa ni más de lo que vale. */
export function ponerDescuento(cuenta: readonly Renglon[], id: string, pesos: number): Renglon[] {
  return cuenta.map((r) => {
    if (r.id !== id) return r
    const tope = Math.max(0, Math.round(r.precio * r.cantidad) - (r.redondeo ?? 0))
    return { ...r, descuento: Math.max(0, Math.min(tope, Math.round(pesos) || 0)) }
  })
}

/** La rebaja que corresponde a un % del renglón, en pesos enteros. */
export function descuentoPorPorcentaje(r: Pick<Renglon, 'precio' | 'cantidad' | 'redondeo'>, porcentaje: number): number {
  const base = Math.max(0, Math.round(r.precio * r.cantidad) - (r.redondeo ?? 0))
  return Math.round((base * Math.max(0, Math.min(100, porcentaje))) / 100)
}

/**
 * LA CUENTA CON LAS PROMOCIONES PUESTAS, que es la que se ve y la que se
 * cobra. La promo se suma a la rebaja del renglón solo para mostrar y sumar:
 * al servidor va la rebaja a mano, y la promo la vuelve a aplicar él.
 */
export function conPromociones(cuenta: readonly Renglon[], rebajas: readonly RebajaAplicada[]): Renglon[] {
  if (rebajas.length === 0) return [...cuenta]
  const porRenglon = new Map<string, number>()
  for (const r of rebajas) porRenglon.set(r.lineaId, (porRenglon.get(r.lineaId) ?? 0) + r.descuento)
  return cuenta.map((r) => {
    const promo = porRenglon.get(r.id)
    return promo === undefined ? r : { ...r, descuento: r.descuento + promo }
  })
}

/** Lo que sale arriba a la derecha: el total, cuántos renglones y cuánto se rebajó. */
export function resumenDeLaCuenta(cuentaConPromos: readonly Renglon[]): { total: number; lineas: number; descuentos: number } {
  return {
    total: cuentaConPromos.reduce((suma, r) => suma + lineaTotal(r), 0),
    lineas: cuentaConPromos.length,
    descuentos: cuentaConPromos.reduce((suma, r) => suma + r.descuento, 0),
  }
}

/**
 * LA UNIDAD COMO SE LEE: "kg" y no "KG". El catálogo la guarda como la
 * escribió quien cargó el producto; en la pantalla va siempre en minúscula,
 * que es como se escribe la unidad. Al servidor va la del catálogo, sin tocar.
 */
export function unidadEnPantalla(unidad: string | null | undefined): string {
  return (unidad ?? '').trim().toLowerCase()
}

/** "0,842 kg", "2" o "6": la cantidad como se lee en la caja. */
export function cantidadEnPalabras(r: Pick<Renglon, 'cantidad' | 'unidad'>): string {
  if (esGranel(r)) return `${r.cantidad.toFixed(3).replace('.', ',')} ${unidadEnPantalla(r.unidad)}`
  return String(r.cantidad).replace('.', ',')
}

/** "$1.990/kg" para lo que se pesa; "$1.290" para lo demás. */
export function precioEnPantalla(precio: string, unidad: string | null | undefined): string {
  return esGranel({ unidad: unidad ?? '' }) ? `${precio}/${unidadEnPantalla(unidad)}` : precio
}

// ---------- Lo que se guarda en el computador ----------

/**
 * LA CUENTA A MEDIO ARMAR SOBREVIVE A UN F5. Se guarda con el negocio
 * adentro y con la hora: la de otro negocio o la de hace más de doce horas no
 * se recupera. Las claves son fijas para que el cierre de sesión las borre
 * (ver `lib/al-cerrar-sesion`): el cajero que entra no ve la cuenta del que se
 * fue.
 */
export const CLAVE_DE_LA_CUENTA = 'gestio.caja-instalada.cuenta'
export const CLAVE_DE_LAS_EN_ESPERA = 'gestio.caja-instalada.en-espera'
const VENCE_EN_MS = 12 * 60 * 60 * 1000

type Almacen = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function almacenDelNavegador(): Almacen | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

interface Guardado<T> {
  negocio: string
  guardadoEn: number
  dato: T
}

function guardar<T>(clave: string, negocio: string, dato: T, vacio: boolean, almacen: Almacen | null, ahora: number) {
  if (almacen === null) return
  try {
    if (vacio) almacen.removeItem(clave)
    else almacen.setItem(clave, JSON.stringify({ negocio, guardadoEn: ahora, dato } satisfies Guardado<T>))
  } catch {
    // Sin almacenamiento la caja sigue vendiendo: perder el respaldo no la frena.
  }
}

function leer<T>(clave: string, negocio: string, almacen: Almacen | null, ahora: number): T | null {
  if (almacen === null) return null
  try {
    const crudo = almacen.getItem(clave)
    if (!crudo) return null
    const g = JSON.parse(crudo) as Guardado<T>
    if (g.negocio !== negocio || ahora - g.guardadoEn > VENCE_EN_MS) return null
    return g.dato
  } catch {
    return null
  }
}

export function guardarCuenta(negocio: string, cuenta: readonly Renglon[], almacen = almacenDelNavegador(), ahora = Date.now()) {
  guardar(CLAVE_DE_LA_CUENTA, negocio, cuenta, cuenta.length === 0, almacen, ahora)
}

export function leerCuenta(negocio: string, almacen = almacenDelNavegador(), ahora = Date.now()): Renglon[] {
  const dato = leer<Renglon[]>(CLAVE_DE_LA_CUENTA, negocio, almacen, ahora)
  return Array.isArray(dato) ? dato : []
}

// ---------- En espera ----------

/** Una cuenta apartada para atender al que sigue ("se le olvidó la leche"). */
export interface CuentaEnEspera {
  id: string
  apartadaEn: number
  renglones: Renglon[]
}

export function apartar(enEspera: readonly CuentaEnEspera[], cuenta: readonly Renglon[], id: string, ahora: number): CuentaEnEspera[] {
  if (cuenta.length === 0) return [...enEspera]
  return [...enEspera, { id, apartadaEn: ahora, renglones: [...cuenta] }]
}

/**
 * Retoma una cuenta apartada. Si ya había otra a medio armar, esa queda en
 * espera en su lugar: retomar nunca bota renglones.
 */
export function retomar(
  enEspera: readonly CuentaEnEspera[],
  id: string,
  cuentaActual: readonly Renglon[],
  idNuevo: string,
  ahora: number,
): { cuenta: Renglon[]; enEspera: CuentaEnEspera[] } {
  const elegida = enEspera.find((c) => c.id === id)
  if (elegida === undefined) return { cuenta: [...cuentaActual], enEspera: [...enEspera] }
  const resto = enEspera.filter((c) => c.id !== id)
  return { cuenta: [...elegida.renglones], enEspera: apartar(resto, cuentaActual, idNuevo, ahora) }
}

export function guardarEnEspera(negocio: string, enEspera: readonly CuentaEnEspera[], almacen = almacenDelNavegador(), ahora = Date.now()) {
  guardar(CLAVE_DE_LAS_EN_ESPERA, negocio, enEspera, enEspera.length === 0, almacen, ahora)
}

export function leerEnEspera(negocio: string, almacen = almacenDelNavegador(), ahora = Date.now()): CuentaEnEspera[] {
  const dato = leer<CuentaEnEspera[]>(CLAVE_DE_LAS_EN_ESPERA, negocio, almacen, ahora)
  return Array.isArray(dato) ? dato : []
}
