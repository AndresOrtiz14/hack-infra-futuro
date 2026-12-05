/**
 * LO QUE UNA PANTALLA YA TRAJO, RECORDADO MIENTRAS LA APP ESTÁ ABIERTA.
 *
 * Stock pide la lista entera de productos y la de existencias cada vez que se
 * monta. En una botillería con 2.149 productos eso son varios segundos de
 * tabla gris, y se pagaban de nuevo cada vez que la persona volvía a Stock
 * desde el menú (Vencimientos y Mermas son ítems del menú que abren esta misma
 * pantalla), aunque hubiera estado ahí hace un minuto.
 *
 * Ahora lo último que llegó queda en memoria: al volver se muestra al tiro y se
 * pide de nuevo por detrás, y cuando llega lo nuevo reemplaza a lo recordado.
 * Es solo memoria de la pestaña del navegador, a propósito: no se guarda nada
 * en el equipo, y recargar la página o cambiar de local (que recarga) parte
 * de cero.
 *
 * La clave lleva la empresa, la persona y el local: el navegador del mostrador
 * lo usan varias personas, y la que entra después no puede ver por un segundo
 * el stock de otro local ni de otra empresa.
 */
import { useFetch } from './useFetch'

/**
 * Cuánto vale lo recordado. Pasado esto se vuelve a mostrar la carga en vez de
 * números viejos: el que vuelve después de almorzar no tiene por qué ver, ni
 * por un segundo, el stock de la mañana.
 */
export const VIGENCIA_MS = 15 * 60 * 1000

/** Pocas entradas: una por pantalla y persona alcanza, y la lista de productos pesa. */
const MAXIMO_DE_ENTRADAS = 6

const memoria = new Map<string, { dato: unknown; cuando: number }>()

export function recordado<T>(clave: string, ahora: number = Date.now()): T | null {
  const guardado = memoria.get(clave)
  if (!guardado) return null
  if (ahora - guardado.cuando > VIGENCIA_MS) {
    memoria.delete(clave)
    return null
  }
  return guardado.dato as T
}

export function recordar<T>(clave: string, dato: T, ahora: number = Date.now()): void {
  // Se borra y se vuelve a poner para que quede al final: lo que se descarta
  // al pasar del máximo es lo que hace más rato que nadie usa.
  memoria.delete(clave)
  memoria.set(clave, { dato, cuando: ahora })
  while (memoria.size > MAXIMO_DE_ENTRADAS) {
    const masVieja = memoria.keys().next().value
    if (masVieja === undefined) break
    memoria.delete(masVieja)
  }
}

/** Para los tests. */
export function olvidarTodo(): void {
  memoria.clear()
}

/**
 * La clave de lo recordado: qué se trajo, de qué empresa, para quién y de qué
 * local. `null` si todavía no se sabe quién es (entonces no se recuerda nada).
 */
export function claveDeMemoria(
  que: string,
  quien: { tenantId: string; usuarioId: string } | null,
  local: string | null,
): string | null {
  if (quien === null) return null
  return [que, quien.tenantId, quien.usuarioId, local ?? 'sin-local'].join('|')
}

/**
 * `useFetch` que arranca con lo recordado. Devuelve lo mismo que `useFetch`:
 * con algo recordado, `loading` ya es `false` (hay qué mostrar) y `deLaMemoria`
 * es `true` hasta que llega lo nuevo, para avisar que se está poniendo al día.
 *
 * `mantenerAlCambiar` es el de `useFetch`: para la lista de a una página, en
 * que cambiar de página cambia la clave y vaciar la tabla en cada clic haría
 * perder el lugar. Por eso lo que llega se recuerda con la clave con que se
 * PIDIÓ, y no con la de la pantalla en ese momento: con lo de antes a la
 * vista, recordarlo bajo la clave nueva guardaría la página anterior como si
 * fuera la siguiente.
 */
export function useFetchConMemoria<T>(
  clave: string | null,
  fn: () => Promise<T>,
  { mantenerAlCambiar = false }: { mantenerAlCambiar?: boolean } = {},
) {
  const q = useFetch<T>(
    () =>
      fn().then((dato) => {
        if (clave !== null) recordar(clave, dato)
        return dato
      }),
    [clave],
    { mantenerAlCambiar },
  )
  const guardado = clave !== null ? recordado<T>(clave) : null
  const data = q.data ?? guardado
  const trayendo = q.loading || q.refrescando
  return {
    ...q,
    data,
    loading: trayendo && data === null,
    refrescando: trayendo && data !== null,
    /**
     * Lo que se ve es lo recordado y lo nuevo todavía no llega. Distinto de
     * `refrescando`, que también es la recarga tras guardar algo: esa no se
     * anuncia, porque lo de la pantalla ya es de recién.
     */
    deLaMemoria: trayendo && q.data === null && guardado !== null,
  }
}
