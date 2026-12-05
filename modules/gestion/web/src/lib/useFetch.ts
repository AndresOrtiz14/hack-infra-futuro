import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Hook mínimo de fetch: data/loading/error + reload. Usa un número de secuencia
 * para descartar respuestas viejas (races) y updates tras el desmontaje.
 *
 * `loading` es SOLO la primera carga (cuando todavía no hay nada que mostrar).
 * Las recargas posteriores —las que dispara cada mutación— dejan los datos
 * viejos en pantalla y marcan `refrescando`: antes toda mutación hacía
 * desaparecer la tabla detrás de un "Cargando" y volver, un parpadeo que en el
 * mostrador se siente como que la pantalla se rompió.
 *
 * Cuando cambian las `deps` sí se limpia: ahí los datos viejos son de OTRA
 * entidad y mostrarlos mientras llega lo nuevo sería mentir.
 *
 * SALVO QUE SEA LO MISMO CON OTRA VENTANA (`mantenerAlCambiar`, 03-11-2026).
 * Cambiar Semana por Año en el Resumen cambia las `deps`, pero se piden las
 * mismas ventas con otro rango: limpiar ahí mandaba la pantalla entera a
 * "Cargando" y volvía. Con la opción, lo de antes queda (`refrescando`) y la
 * pantalla decide qué partes ya no corresponden (ver `lib/ventas-del-periodo`).
 *
 * SOBRE CANCELAR: el número de secuencia descarta la respuesta vieja, así que
 * la pantalla nunca pinta datos de la anterior, que es el problema que se ve.
 * Lo que NO hace es abortar el pedido en vuelo: la respuesta llega igual y se
 * tira. Eso solo cuesta datos móviles, y arreglarlo obliga a pasar un `signal`
 * por las setenta funciones de `api/`. Queda anotado como decisión, no como
 * olvido: el día que el consumo importe, se hace ahí.
 */
export function useFetch<T>(fn: () => Promise<T>, deps: unknown[] = [], { mantenerAlCambiar = false } = {}) {
  const [data, setData] = useState<T | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)
  /** Espejo de `data` para decidir sin meterlo en las deps del callback. */
  const hayDatos = useRef(false)

  const buscar = useCallback(
    (limpiar: boolean) => {
      const id = ++seq.current
      if (limpiar) {
        hayDatos.current = false
        setData(null)
      }
      setCargando(true)
      setError(null)
      fn()
        .then((d) => {
          if (seq.current !== id) return
          hayDatos.current = true
          setData(d)
        })
        .catch((e) => {
          if (seq.current === id) setError(e instanceof Error ? e.message : 'Error')
        })
        .finally(() => {
          if (seq.current === id) setCargando(false)
        })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    deps,
  )

  /** Para las mutaciones: refresca sin vaciar la pantalla. */
  const reload = useCallback(() => buscar(false), [buscar])

  useEffect(() => {
    buscar(!mantenerAlCambiar)
    return () => {
      seq.current++ // invalida respuestas en vuelo al desmontar o cambiar deps
    }
  }, [buscar, mantenerAlCambiar])

  return {
    data,
    /** Primera carga: no hay nada que mostrar todavía. */
    loading: cargando && data === null,
    /** Recarga con datos ya en pantalla (para un spinner discreto, si hace falta). */
    refrescando: cargando && data !== null,
    error,
    reload,
    setData,
  }
}
