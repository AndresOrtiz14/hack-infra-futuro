import { clp } from './format'
import { intentoPara, type IntentoDeGuardado } from './intento-de-guardado'

/**
 * "DEVOLVER CASCOS" EN CAJA (#31 de la lista del 29-11). El cliente trae los
 * cascos y no compra nada: se le paga la garantía desde el cajón. El monto lo
 * pone el servidor con el valor del casco de cada producto; acá solo se dice
 * antes cuánto va a salir, con la misma cuenta.
 */

/** Lo que la ventana necesita saber de un producto. */
export interface ProductoConCasco {
  id: string
  nombre: string
  activo: boolean
  depositoEnvase?: number | null
}

/** Solo los productos que tienen casco (envase retornable), por nombre. */
export function productosConCasco<P extends ProductoConCasco>(productos: readonly P[]): P[] {
  return productos
    .filter((p) => p.activo && (p.depositoEnvase ?? 0) > 0)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
}

/** Cuántos cascos, si lo escrito es un entero entre 1 y 999; si no, `null`. */
export function cantidadDeCascos(texto: string): number | null {
  const limpio = texto.trim()
  if (!/^\d{1,3}$/.test(limpio)) return null
  const n = Number(limpio)
  return n >= 1 ? n : null
}

/** Lo que sale del cajón: el valor del casco por la cantidad. */
export function montoDeLaDevolucion(deposito: number | null | undefined, cantidad: number | null): number {
  return cantidad === null ? 0 : (deposito ?? 0) * cantidad
}

/** El botón aparece solo con Envases encendido en el negocio. */
export function seDevuelvenCascos(modulosDelNegocio: readonly string[] | null | undefined): boolean {
  return (modulosDelNegocio ?? []).includes('envases_retornables')
}

/**
 * LA CLAVE DE LA DEVOLUCIÓN (hallazgo C de la revisión del 30-11 y hallazgo
 * 1.1 del ciclo del 01-12).
 *
 * Mientras no se sepa cómo terminó el último envío (se cortó la señal, venció
 * el tiempo), la clave se conserva aunque la cajera corrija la cantidad o el
 * producto: el servidor puede haber pagado ya, y con la misma clave devuelve
 * lo que salió la primera vez en vez de pagar otra vez. Si se cambiara la
 * clave, 6 cascos que sí salieron y un reintento con 4 serían dos devoluciones
 * ($1.800 + $1.200) por una sola entrega.
 *
 * Hay clave nueva solo después de un éxito o de un rechazo del servidor: en
 * esos dos casos la pantalla deja el intento en `null` (`intentoDespuesDelError`
 * lo hace con el rechazo).
 */
export function intentoDeLaDevolucion(
  previo: IntentoDeGuardado | null,
  datos: { cajaId: string; productoId: string; cantidad: number },
): IntentoDeGuardado {
  if (previo !== null) return previo
  return intentoPara(null, { que: 'cascos', cajaId: datos.cajaId, productoId: datos.productoId, cantidad: datos.cantidad }, 'cascos')
}

/**
 * LO QUE SE LE DICE A LA CAJERA CUANDO EL SERVIDOR PAGÓ OTRA COSA. Si el
 * reintento llevaba la clave de un envío que sí había salido, el servidor
 * contesta el monto de la primera vez. Si ese monto no es el que la pantalla
 * esperaba con la cantidad nueva, hay que decirlo claro, porque en el cajón
 * falta lo de la primera vez y no lo de ahora. `null` si salió lo esperado.
 *
 * Solo vale para el reintento con la clave de un envío anterior que quedó sin
 * respuesta (`reutilizoLaClave`). En el primer envío no hubo nada antes: si el
 * monto cambió es porque el administrador cambió el valor del casco con la
 * ventana abierta, y el dinero sí salió (hallazgo 2.4 del ciclo del 01-12).
 */
export function avisoSiYaHabiaSalido(esperado: number, salio: number, reutilizoLaClave: boolean): string | null {
  if (!reutilizoLaClave || salio === esperado) return null
  return `Ya habían salido ${clp(salio)} de garantía por esta devolución; no se sacó otra vez.`
}
