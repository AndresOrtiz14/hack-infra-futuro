/**
 * PREGUNTAR CADA TANTO, SIN APILAR CONSULTAS.
 *
 * El cobro con la máquina se consulta cada dos segundos hasta que termina
 * (§13.5 del PRD). Un `setInterval` no sirve: si el servidor tarda tres segundos
 * en contestar, se juntan dos consultas en el aire, y la que llega última puede
 * ser la más vieja. Acá la espera corre desde que TERMINA una consulta, y nunca
 * hay dos a la vez: ni dentro de una vuelta, ni entre una vuelta que se apagó y
 * la que empieza (cuando el cobro cambia de momento y la pregunta se reinicia).
 */
export interface Preguntador {
  /**
   * Empieza a preguntar cada `cadaMs`, la primera vez también después de
   * `cadaMs`. `sigueVigente` dice si la vuelta sigue encendida cuando vuelve la
   * respuesta: si se apagó en el medio, la respuesta ya no es de nadie.
   * Devuelve cómo apagarla.
   */
  empezar(preguntar: (sigueVigente: () => boolean) => Promise<void>, cadaMs: number): () => void
}

export function crearPreguntador(): Preguntador {
  /** La consulta en el aire, de esta vuelta o de una anterior que ya se apagó. */
  let enVuelo: Promise<void> | null = null

  return {
    empezar(preguntar, cadaMs) {
      let vigente = true
      let reloj: ReturnType<typeof setTimeout> | undefined

      const vuelta = async () => {
        while (enVuelo !== null) await enVuelo
        if (!vigente) return
        const consulta: Promise<void> = preguntar(() => vigente)
          // Quien pregunta maneja sus errores; uno que se escape no puede cortar la vuelta.
          .catch(() => undefined)
          .finally(() => {
            if (enVuelo === consulta) enVuelo = null
          })
        enVuelo = consulta
        await consulta
        if (vigente) reloj = setTimeout(() => void vuelta(), cadaMs)
      }

      reloj = setTimeout(() => void vuelta(), cadaMs)
      return () => {
        vigente = false
        clearTimeout(reloj)
      }
    },
  }
}
