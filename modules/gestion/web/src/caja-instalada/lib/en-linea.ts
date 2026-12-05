import { useEffect, useState } from 'react'
import { ErrorDelSistemaError, SinConexionError } from '../../api/errores'

/** Lo que se espera a que el servidor conteste el pedido corto (#19). */
export const ESPERA_DEL_SERVIDOR_MS = 3_000

/** Cada cuánto se le pregunta al servidor, con red, para la cabecera. */
const CADA_CUANTO_SE_PREGUNTA_MS = 20_000

/** Lo que contestó (o no) el servidor a un pedido corto. */
export type RespuestaDelServidor<T> = { contesto: true; valor: T | null } | { contesto: false }

/**
 * ¿EL SERVIDOR CONTESTA? (#19 de la lista del 29-11). Hay red no quiere decir
 * que haya internet: con el wifi del local sin salida, o con el servidor caído,
 * `navigator.onLine` dice que sí y la caja intentaba mandar la venta y se
 * quedaba esperando. Esto manda un pedido corto con tiempo límite:
 *
 * - si contesta, con lo que sea (también un error del servidor, que es una
 *   respuesta), está en línea;
 * - si no contesta a tiempo, no hay conexión, o el proxy dice que el servidor
 *   está caído (502, 503, 504), se trabaja sin internet.
 */
export async function preguntarAlServidor<T>(
  pedido: () => Promise<T>,
  topeMs: number = ESPERA_DEL_SERVIDOR_MS,
): Promise<RespuestaDelServidor<T>> {
  let reloj: ReturnType<typeof setTimeout> | undefined
  const vencido = new Promise<'vencido'>((resolver) => {
    reloj = setTimeout(() => resolver('vencido'), topeMs)
  })
  try {
    const valor = await Promise.race([pedido(), vencido])
    return valor === 'vencido' ? { contesto: false } : { contesto: true, valor }
  } catch (error) {
    // Sin conexión (o el fetch que no llegó) no es una respuesta. Tampoco el
    // 502, 503 o 504: es el proxy diciendo que el servidor está caído. Un 4xx
    // o un 500 sí son del servidor, que contestó.
    if (error instanceof SinConexionError || error instanceof TypeError) return { contesto: false }
    if (error instanceof ErrorDelSistemaError && [502, 503, 504].includes(error.status)) return { contesto: false }
    return { contesto: true, valor: null }
  } finally {
    clearTimeout(reloj)
  }
}

/**
 * SI EL COMPUTADOR TIENE INTERNET. Lo dice la cabecera de la caja ("En línea"
 * o "Sin internet") y lo usan los avisos de lo que no se puede sin internet. El
 * cobro, además, le pregunta al servidor justo antes de decidir (`Vender.tsx`).
 *
 * `navigator.onLine` en falso es seguro (no hay red); en verdadero solo dice
 * que hay una red. Por eso, con red, se le pregunta al servidor cada tanto con
 * `pregunta` (un pedido corto) y la cabecera dice "Sin internet" si no contesta.
 * Sin `pregunta` se queda con lo que dice el navegador, como antes.
 */
export function useEnLinea(pregunta?: () => Promise<unknown>): boolean {
  const [hayRed, setHayRed] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  const [contesta, setContesta] = useState(true)
  useEffect(() => {
    const si = () => setHayRed(true)
    const no = () => setHayRed(false)
    window.addEventListener('online', si)
    window.addEventListener('offline', no)
    // Y cada tanto se mira igual: un evento perdido (el computador que se
    // durmió, el programa que estaba minimizado) dejaba la cabecera diciendo
    // "En línea" sin red, y la caja vendiendo como si mandara al servidor.
    const reloj = window.setInterval(() => setHayRed(navigator.onLine), 5_000)
    return () => {
      window.removeEventListener('online', si)
      window.removeEventListener('offline', no)
      window.clearInterval(reloj)
    }
  }, [])
  useEffect(() => {
    if (pregunta === undefined || !hayRed) return
    let vigente = true
    const preguntar = () =>
      void preguntarAlServidor(pregunta).then((r) => {
        if (vigente) setContesta(r.contesto)
      })
    preguntar()
    const reloj = window.setInterval(preguntar, CADA_CUANTO_SE_PREGUNTA_MS)
    return () => {
      vigente = false
      window.clearInterval(reloj)
    }
    // `pregunta` cambia en cada render del que llama: se pregunta por la red, no por eso.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hayRed])
  return hayRed && (pregunta === undefined || contesta)
}
