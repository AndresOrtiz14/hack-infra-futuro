import { nuevaClaveDeIntento } from '../api/clave-de-intento'
import { RespuestaConError } from '../api/errores'

/**
 * LA CLAVE DE UN GUARDADO QUE MUEVE PLATA: UN GASTO, UNA RECARGA, UNA SEÑA.
 *
 * Si se corta la señal al guardar, el servidor puede haberlo anotado igual y
 * la pantalla pide reintentar. Con la misma clave, el reintento es el mismo
 * gasto y la caja baja una sola vez (ver `clave-de-intento.ts`).
 *
 * La clave se conserva mientras lo que se manda sea lo mismo. Si entre un
 * intento y otro la persona corrige el monto o la cuenta, es otro guardado y
 * lleva clave nueva: con la vieja, el servidor devolvería lo que guardó antes
 * y se perdería la corrección sin avisar.
 *
 * Después de guardar bien, la pantalla vuelve a `null` para que el próximo
 * sea otro intento.
 */
export interface IntentoDeGuardado {
  clave: string
  firma: string
}

export function intentoPara(
  previo: IntentoDeGuardado | null,
  datos: unknown,
  prefijo: string,
): IntentoDeGuardado {
  const firma = JSON.stringify(datos)
  if (previo !== null && previo.firma === firma) return previo
  return { clave: nuevaClaveDeIntento(prefijo), firma }
}

/**
 * EL INTENTO DESPUÉS DE UN ERROR (24-10-2026). Si el servidor contestó que no
 * (la clave del administrador mal escrita, un monto de más), no hizo nada: el
 * próximo envío es otro intento y lleva clave nueva. Si no se sabe qué pasó
 * (se cortó la señal, venció el tiempo, falló el servidor), puede haberlo
 * hecho: se conserva la clave, y el reintento es el mismo.
 */
export function intentoDespuesDelError(previo: IntentoDeGuardado | null, error: unknown): IntentoDeGuardado | null {
  return error instanceof RespuestaConError ? null : previo
}

/**
 * LA CLAVE DE LA PLATA QUE ENTRA A LA CAJA CAMBIA CON EL MONTO (#10 de la
 * lista del 29-11-2026). "Poner plata" y "Abrir la caja" guardaban una clave
 * por ventana: si se cortaba la conexión y la persona corregía el monto, el
 * reintento viajaba con la misma clave y el servidor se quedaba con el
 * primero, sin avisar. Como el cobro: el mismo monto en la misma cuenta es el
 * mismo intento; otro monto es otro.
 */
export function intentoDeLaCaja(
  previo: IntentoDeGuardado | null,
  que: 'apertura' | 'puse-plata' | 'movimiento',
  datos: { cuentaId: string | null; monto: number },
): IntentoDeGuardado {
  return intentoPara(previo, { que, cuentaId: datos.cuentaId, monto: datos.monto }, que)
}
