import { RespuestaConError, textoDelServidor } from '../api/errores'
import { clp } from './format'
import { intentoPara, type IntentoDeGuardado } from './intento-de-guardado'

/**
 * EL PAGO QUE NO CALZA CON LA DEUDA (auditoría del 03-11).
 *
 * "Anotar pago" abría con la deuda escrita ($21.750) y el cursor al final: el
 * "5000" que se tipeó se pegó detrás y se anotó un pago de $217.505.000, sin
 * preguntar, aunque era diez mil veces lo que la vecina debía. Pagar de más se
 * permite (a veces deja plata a cuenta), pero casi siempre es un tipeo: antes
 * de mandarlo se pregunta con los números a la vista.
 *
 * El servidor pregunta lo mismo (409 `PAGO_MAYOR_QUE_LA_DEUDA`) cuando la
 * deuda cambió en otro equipo entre que se abrió la ventana y se mandó: ahí
 * valen SUS números, que son los de ahora.
 */
export interface PagoDeMas {
  monto: number
  deuda: number
  /** Lo que le queda a favor al cliente si se anota igual. */
  aFavor: number
}

export const CODIGO_PAGO_DE_MAS = 'PAGO_MAYOR_QUE_LA_DEUDA'

/** ¿Paga más de lo que debe? Con los números para preguntar, o `null` si calza o es menos. */
export function pagoMayorQueLaDeuda(monto: number, deuda: number): PagoDeMas | null {
  if (!Number.isFinite(monto) || !Number.isFinite(deuda) || monto <= deuda) return null
  return { monto, deuda, aFavor: monto - deuda }
}

/** La pregunta, con los tres números: el cero de más se ve al leerla. */
export function preguntaPorElPagoDeMas(p: PagoDeMas): string {
  return `Paga ${clp(p.monto)} y debía ${clp(p.deuda)}: le quedan ${clp(p.aFavor)} a favor. ¿Está bien?`
}

const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/**
 * El 409 del servidor que pregunta lo mismo, con sus números. Cualquier otro
 * error (o un 409 sin los números) es `null`: se muestra como error y no se
 * reenvía nada a ciegas.
 */
export function pagoDeMasDelServidor(err: unknown): PagoDeMas | null {
  if (!(err instanceof RespuestaConError) || err.codigo !== CODIGO_PAGO_DE_MAS) return null
  const monto = numero(err.cuerpo?.monto)
  const deuda = numero(err.cuerpo?.deuda)
  if (monto === null || deuda === null) return null
  return { monto, deuda, aFavor: numero(err.cuerpo?.aFavor) ?? monto - deuda }
}

/**
 * Lo que se dice cuando anular un pago no resultó. El servidor ya manda la
 * frase para cada regla; esto es para cuando no la manda, o cuando el servidor
 * es uno de antes que todavía no tiene la ruta (contesta "Cannot POST" en
 * inglés, que no le dice nada a nadie).
 */
export function mensajeAlAnularElPago(err: unknown): string {
  if (!(err instanceof RespuestaConError)) return err instanceof Error ? err.message : 'No se pudo anular el pago'
  const delServidor = textoDelServidor(err.cuerpo)
  switch (err.codigo) {
    case 'CLAVE_INCORRECTA':
      return delServidor ?? 'Esa no es la clave de un administrador. Revísala y prueba de nuevo.'
    case 'PAGO_DE_FIADO_NO_ENCONTRADO':
      return delServidor ?? 'Ese pago ya no está en la cuenta. Puede que lo hayan anulado desde otro equipo.'
    case 'PAGO_DE_FIADO_NO_SE_ANULA_AQUI':
      return delServidor ?? 'Ese pago no se anula desde Fiado.'
  }
  if (err.status === 404) return 'Anular un pago todavía no está disponible en tu sistema. Prueba de nuevo más tarde.'
  return err.message
}

/** Los medios que alguien coteja: el efectivo al contar el cajón, la tarjeta contra el depósito de la máquina. */
const MEDIOS_QUE_SE_COTEJAN = ['efectivo', 'debito', 'credito']

/**
 * ¿ESTE PAGO PIDE LA CLAVE DE UN ADMINISTRADOR? (auditoría del 12-11, S18)
 *
 * El servidor la pide cuando nadie va a cotejar que el dinero llegó: si no
 * entra a la caja (una rebaja), o si es por transferencia o cheque. Antes
 * "pagó por transferencia" bajaba la deuda sin clave: el cajero podía anotar
 * así un pago en efectivo y quedarse con los billetes.
 */
export function pagoDeFiadoPideClave(entraACaja: boolean, medioPago: string): boolean {
  return !entraACaja || !MEDIOS_QUE_SE_COTEJAN.includes(medioPago)
}

/**
 * LA CLAVE DEL PAGO DE FIADO CAMBIA AL CORREGIR EL MONTO (#81 de la lista del
 * 29-11-2026). Vivía hasta que el pago entraba bien: si se cortaba la señal y
 * la persona corregía el monto, el reintento viajaba con la misma clave y el
 * servidor se quedaba con el primero. Como el cobro: el mismo monto al mismo
 * cliente es el mismo intento; otro monto es otro.
 */
export function intentoDelPagoDeFiado(
  previo: IntentoDeGuardado | null,
  clienteId: string,
  monto: number,
): IntentoDeGuardado {
  return intentoPara(previo, { clienteId, monto }, 'pago-libreta')
}
