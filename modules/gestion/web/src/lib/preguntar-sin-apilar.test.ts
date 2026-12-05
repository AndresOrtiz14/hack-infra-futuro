import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { crearPreguntador } from './preguntar-sin-apilar'

/**
 * "Consulta cada 2 segundos hasta un estado final, sin apilar consultas."
 * Con reloj de mentira, para ver exactamente cuándo sale cada consulta.
 */

/** Una consulta que tarda lo que se le diga, y anota cuándo empezó y terminó. */
function consultaQueTarda(ms: number) {
  const log: string[] = []
  let enElAire = 0
  let maximoEnElAire = 0
  const preguntar = vi.fn(async () => {
    enElAire++
    maximoEnElAire = Math.max(maximoEnElAire, enElAire)
    log.push(`empieza ${Date.now()}`)
    await new Promise((listo) => setTimeout(listo, ms))
    log.push(`termina ${Date.now()}`)
    enElAire--
  })
  return { preguntar, log, maximo: () => maximoEnElAire }
}

describe('preguntar cada 2 segundos, sin apilar', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(0)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('la primera consulta sale a los 2 segundos, y la siguiente 2 segundos después de que vuelve la anterior', async () => {
    const { preguntar, log } = consultaQueTarda(500)
    const apagar = crearPreguntador().empezar(preguntar, 2000)

    await vi.advanceTimersByTimeAsync(1999)
    expect(preguntar).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1 + 500 + 2000 + 500)
    expect(log).toEqual(['empieza 2000', 'termina 2500', 'empieza 4500', 'termina 5000'])
    apagar()
  })

  it('un servidor lento nunca junta dos consultas en el aire', async () => {
    const { preguntar, maximo } = consultaQueTarda(7000)
    const apagar = crearPreguntador().empezar(preguntar, 2000)

    await vi.advanceTimersByTimeAsync(60_000)

    expect(maximo()).toBe(1)
    // 2 s de espera + 7 s de consulta por vuelta: salen a los 2, 11, 20, 29, 38, 47 y 56 s. Siete, no treinta.
    expect(preguntar).toHaveBeenCalledTimes(7)
    apagar()
  })

  it('al apagarla no sale ninguna consulta más, y la que estaba en el aire vuelve como ya no vigente', async () => {
    let vigenteAlVolver: boolean | null = null
    const apagar = crearPreguntador().empezar(async (sigueVigente) => {
      await new Promise((listo) => setTimeout(listo, 1000))
      vigenteAlVolver = sigueVigente()
    }, 2000)

    await vi.advanceTimersByTimeAsync(2500)
    apagar()
    await vi.advanceTimersByTimeAsync(10_000)

    expect(vigenteAlVolver).toBe(false)
  })

  it('al reiniciar (el cobro cambió de momento), la vuelta nueva espera a la consulta que quedó en el aire', async () => {
    const preguntador = crearPreguntador()
    const { preguntar, maximo, log } = consultaQueTarda(5000)

    const apagarPrimera = preguntador.empezar(preguntar, 2000)
    await vi.advanceTimersByTimeAsync(2100) // la primera consulta está en el aire hasta los 7000
    apagarPrimera()
    const apagarSegunda = preguntador.empezar(preguntar, 2000)

    await vi.advanceTimersByTimeAsync(10_000)

    expect(maximo()).toBe(1)
    // La segunda vuelta quería preguntar a los 4100, pero esperó a que la primera volviera a los 7000.
    expect(log.slice(0, 3)).toEqual(['empieza 2000', 'termina 7000', 'empieza 7000'])
    apagarSegunda()
  })

  it('una consulta que falla no corta la vuelta', async () => {
    let veces = 0
    const apagar = crearPreguntador().empezar(async () => {
      veces++
      throw new Error('sin conexión')
    }, 2000)

    await vi.advanceTimersByTimeAsync(6100)

    expect(veces).toBe(3)
    apagar()
  })
})
