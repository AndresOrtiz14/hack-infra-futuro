/**
 * LO QUE SE PIDE APENAS ARRANCA EL SISTEMA (03-11-2026).
 *
 * Al abrir el sistema con sesión, cada pedido esperaba al anterior: primero
 * `/auth/me`, después `/configuracion`, después `/sucursales/activa` y recién
 * ahí los datos de la pantalla. Con la API en California, cada vuelta cuesta
 * unos 300 ms desde Chile, y el Resumen terminaba de llenarse a los 2,5 s
 * (medido en el navegador de Danilo).
 *
 * Los que no dependen de nada más que de la sesión se piden en paralelo apenas
 * arranca, y el que los necesita después toma el pedido que ya va en camino en
 * vez de hacer otro. Cada precarga se toma UNA vez: la segunda vez que alguien
 * pide lo mismo (un refresco, un cambio de local) va a la red como siempre. Y
 * una precarga vieja no sirve: pasada la vigencia se pide de nuevo.
 */

interface Precarga {
  promesa: Promise<unknown>
  desde: number
}

const enCamino = new Map<string, Precarga>()

/** Cuánto sirve una precarga que nadie tomó. */
export const VIGENCIA_DE_LA_PRECARGA_MS = 15_000

/** Lanza el pedido ya y lo deja guardado bajo `clave` para quien lo tome. */
export function precargar(clave: string, pedir: () => Promise<unknown>, ahora: number = Date.now()): void {
  const promesa = pedir()
  // Si nadie la toma y falla, que no quede como error sin atender en la consola:
  // quien la tome recibe el mismo error y lo maneja como siempre.
  promesa.catch(() => {})
  enCamino.set(clave, { promesa, desde: ahora })
}

/**
 * El pedido ya en camino bajo `clave`, si lo hay y está vigente; si no, uno
 * nuevo con `pedir`. Lo que se toma se borra.
 */
export function tomarPrecarga<T>(clave: string, pedir: () => Promise<T>, ahora: number = Date.now()): Promise<T> {
  const precarga = enCamino.get(clave)
  enCamino.delete(clave)
  if (precarga !== undefined && ahora - precarga.desde <= VIGENCIA_DE_LA_PRECARGA_MS) return precarga.promesa as Promise<T>
  return pedir()
}

/** Al cerrar la sesión: lo precargado era de la sesión que se fue. */
export function olvidarPrecargas(): void {
  enCamino.clear()
}

/** La clave del local activo, que pide `SucursalProvider` al montarse. */
export const PRECARGA_DEL_LOCAL_ACTIVO = 'local-activo'
