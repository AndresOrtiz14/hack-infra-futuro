import { tokens } from '../api/client'
import { detalleDelError } from '../api/error-con-detalle'

/**
 * EL INTENTO DE COBRO DEL MOSTRADOR: su clave y lo que se estaba cobrando.
 *
 * La clave de idempotencia hace que el mismo cobro mandado dos veces sea una
 * sola venta. Pero vivía en memoria y se reusaba a ciegas, y eso fallaba de
 * tres maneras (revisión del front del 15-09, roto-15):
 *
 * - Tras un rechazo del servidor (factura sin datos, tope de fiado), el cobro
 *   siguiente mandaba la misma clave, recuperaba la venta rechazada y chocaba
 *   con el mismo error hasta recargar la página.
 * - Tras un corte, si el cajero cambiaba la cuenta, la clave vieja traía la
 *   venta vieja: al SII iba una boleta y el papel decía otra.
 * - Al salir de Vender y volver, la clave se perdía y el mismo cobro salía
 *   como una segunda boleta.
 *
 * La regla ahora: la clave es de UNA cuenta. Se guarda junto con la firma de lo
 * que se cobra (los renglones, el documento, el cliente y si es fiado), en el
 * navegador como el carrito, y se reusa solo si lo que se cobra es lo mismo.
 * Un rechazo del servidor la descarta; un corte o una espera vencida no, porque
 * no se sabe si el servidor lo hizo.
 */

export interface LoQueSeCobra {
  tipoDocumento: string
  clienteId: string
  formaPago: string
  lineas: ReadonlyArray<{
    productoId?: string | null
    descripcion: string
    cantidad: number
    precioUnitarioBruto?: number | null
    tasaIva?: number | string | null
    descuento?: number | null
    unidadMedida?: string | null
  }>
}

export interface IntentoDeCobro {
  clave: string
  firma: string
  guardadoEn: number
}

/** Un intento de ayer no es lo que el cajero está cobrando: el mismo plazo que el carrito. */
const VENCE_EN_MS = 12 * 60 * 60 * 1000

/** La firma de lo que se cobra: dos cobros con la misma firma son la misma venta. */
export function firmaDelCobro(cobro: LoQueSeCobra): string {
  return JSON.stringify([
    cobro.tipoDocumento,
    cobro.clienteId,
    cobro.formaPago,
    cobro.lineas.map((l) => [
      l.productoId ?? null,
      l.descripcion,
      l.cantidad,
      l.precioUnitarioBruto ?? null,
      l.tasaIva ?? null,
      l.descuento ?? 0,
      l.unidadMedida ?? null,
    ]),
  ])
}

/**
 * LA CLAVE CON QUE SE COBRA ESTA CUENTA.
 *
 * La del intento guardado si es la misma cuenta (un reintento tras un corte, o
 * volver a la pantalla), y una nueva si la cuenta cambió o no había intento.
 */
export function intentoParaCobrar(
  guardado: IntentoDeCobro | null,
  firma: string,
  nuevaClave: () => string,
  ahora = Date.now(),
): IntentoDeCobro {
  if (guardado !== null && guardado.firma === firma && ahora - guardado.guardadoEn <= VENCE_EN_MS) {
    return guardado
  }
  return { clave: nuevaClave(), firma, guardadoEn: ahora }
}

/**
 * ¿EL SERVIDOR DIJO QUE NO?
 *
 * Un 4xx es una respuesta: el servidor miró el pedido y lo rechazó, así que no
 * hizo nada y el próximo cobro es un intento nuevo. Salvo el 408 y el 429, que
 * dicen "ahora no" y no "así no". Sin respuesta (corte, espera vencida) o con
 * un 5xx no se sabe qué pasó, y la clave se conserva para que el reintento no
 * cobre dos veces.
 */
export function esRechazoDelServidor(error: unknown): boolean {
  const { status } = detalleDelError(error)
  if (status === null) return false
  return status >= 400 && status < 500 && status !== 408 && status !== 429
}

/**
 * EL INTENTO QUE QUEDA EN PIE CUANDO LA CUENTA CAMBIA A MANO.
 *
 * Ninguno, si la cuenta quedó vacía: vaciarla (o sacarle el último renglón) es
 * abandonar el cobro.
 *
 * La firma distingue dos cuentas DISTINTAS, pero no dos clientes que compran lo
 * mismo, y en un almacén "una leche" se vende cien veces al día. Si tras un
 * corte el cajero vacía la cuenta en vez de reintentar, y el cliente siguiente
 * compra exactamente lo mismo, la firma vuelve a coincidir: con la clave vieja
 * el servidor le devolvía la venta del cliente ANTERIOR, la del que estaba
 * pagando no quedaba registrada en ninguna parte y el papel salía con el folio
 * del otro. Sacar un renglón de una cuenta de tres no cierra nada: ese cambio
 * ya lo distingue la firma.
 */
export function intentoTrasCambiarLaCuenta(
  guardado: IntentoDeCobro | null,
  renglonesQueQuedan: number,
): IntentoDeCobro | null {
  return renglonesQueQuedan <= 0 ? null : guardado
}

const clave = () => `gestio:intento-de-cobro:${tokens.tenant ?? 'sin-tenant'}`

export function leerIntento(): IntentoDeCobro | null {
  try {
    const crudo = localStorage.getItem(clave())
    if (!crudo) return null
    const dato = JSON.parse(crudo) as Partial<IntentoDeCobro>
    if (typeof dato.clave !== 'string' || typeof dato.firma !== 'string' || typeof dato.guardadoEn !== 'number') {
      return null
    }
    return { clave: dato.clave, firma: dato.firma, guardadoEn: dato.guardadoEn }
  } catch {
    return null
  }
}

export function guardarIntento(intento: IntentoDeCobro): void {
  try {
    localStorage.setItem(clave(), JSON.stringify(intento))
  } catch {
    // Sin almacenamiento el cobro sigue: solo se pierde el respaldo al salir de la pantalla.
  }
}

export function olvidarIntento(): void {
  try {
    localStorage.removeItem(clave())
  } catch {
    // Nada guardado que olvidar.
  }
}
