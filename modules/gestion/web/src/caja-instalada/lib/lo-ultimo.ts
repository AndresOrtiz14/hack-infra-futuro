import { tokens } from '../../api/client'
import { ErrorDelSistemaError, SinConexionError } from '../../api/errores'
import { almacenEnElComputador, type Almacen } from './base-local'

/**
 * LO ÚLTIMO QUE SE SUPO, PARA VENDER SIN INTERNET (30-10-2026).
 *
 * Cada vez que la caja trae algo del servidor (el catálogo, las promociones
 * vigentes, lo apagado en el local, los clientes, el emisor, el turno), lo
 * deja guardado en el computador. Sin conexión se usa lo guardado, y la caja
 * sigue vendiendo con los precios de la última vez que hubo internet.
 *
 * Solo cuando NO SE PUDO PREGUNTAR: sin internet, la red que no contesta o el
 * servidor caído (un 5xx). Cuando el servidor contestó que no (un 4xx: sin
 * permiso, el plan vencido), eso es lo que hay que mostrar, y lo guardado no
 * lo tapa.
 *
 * Cada negocio y cada local tiene lo suyo: la caja que cambia de local no vende
 * con el catálogo del otro.
 */

export interface LoGuardado {
  clave: string
  valor: unknown
  /** Cuándo se trajo del servidor (ISO). */
  guardadoEn: string
}

export interface DondeEstoy {
  negocio: string | null
  sucursal: string | null
}

export function claveDeLoUltimo(nombre: string, donde: DondeEstoy): string {
  return `${donde.negocio ?? ''}|${donde.sucursal ?? ''}|${nombre}`
}

/** ¿El error es que no se pudo preguntar? Sin red, sin respuesta a tiempo o el servidor caído. */
export function noSePudoPreguntar(error: unknown): boolean {
  return error instanceof SinConexionError || error instanceof ErrorDelSistemaError
}

export interface OpcionesDeLoUltimo {
  almacen: Almacen<LoGuardado>
  enLinea: () => boolean
  donde: () => DondeEstoy
  ahora?: () => Date
}

/**
 * Pide al servidor y guarda lo que contestó; si no se pudo preguntar, devuelve
 * lo guardado. Sin internet ni siquiera pregunta: el navegador ya sabe que no
 * hay red y el pedido solo demoraría. Sin nada guardado, el error de siempre.
 */
export async function conRespaldo<T>(nombre: string, pedir: () => Promise<T>, opciones: OpcionesDeLoUltimo): Promise<T> {
  const clave = claveDeLoUltimo(nombre, opciones.donde())
  const guardado = async (): Promise<T | undefined> => (await opciones.almacen.leer(clave))?.valor as T | undefined
  if (!opciones.enLinea()) {
    const ya = await guardado()
    if (ya !== undefined) return ya
    throw new SinConexionError()
  }
  try {
    const valor = await pedir()
    // Sin esperar: guardar no puede demorar la pantalla, y si falla, la próxima vez se guarda.
    void opciones.almacen.poner({ clave, valor, guardadoEn: (opciones.ahora?.() ?? new Date()).toISOString() }).catch(() => undefined)
    return valor
  } catch (error) {
    if (!noSePudoPreguntar(error)) throw error
    const ya = await guardado()
    if (ya !== undefined) return ya
    throw error
  }
}

let almacen: Almacen<LoGuardado> | null = null
const opcionesDeLaCaja = (): OpcionesDeLoUltimo => ({
  almacen: (almacen ??= almacenEnElComputador<LoGuardado>('lo-ultimo')),
  enLinea: () => (typeof navigator === 'undefined' ? true : navigator.onLine),
  donde: () => ({ negocio: tokens.tenant, sucursal: tokens.sucursal }),
})

/** `conRespaldo` en la base de la caja, con el negocio y el local de la sesión. */
export function loUltimo<T>(nombre: string, pedir: () => Promise<T>): Promise<T> {
  return conRespaldo(nombre, pedir, opcionesDeLaCaja())
}

/** Deja anotado algo que se supo por otro lado (abrir la caja dice que hay turno). */
export function anotarLoUltimo(nombre: string, valor: unknown): void {
  const o = opcionesDeLaCaja()
  void o.almacen.poner({ clave: claveDeLoUltimo(nombre, o.donde()), valor, guardadoEn: new Date().toISOString() }).catch(() => undefined)
}
