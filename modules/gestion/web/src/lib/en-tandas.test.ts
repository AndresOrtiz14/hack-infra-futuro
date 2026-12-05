import { describe, expect, it } from 'vitest'
import { enTandas } from './en-tandas'

/**
 * QUE NO SALGAN TODOS LOS PEDIDOS JUNTOS.
 *
 * La lista de Recetas pide la receta de cada plato. Con `Promise.all` sobre un
 * catálogo de ochocientos eran ochocientos pedidos en el mismo instante: el
 * navegador encola, el servidor recibe la avalancha y la pantalla que los pidió
 * es la última en dibujarse. Lo que se prueba acá es el tope y el orden, que es
 * todo lo que la pantalla necesita para seguir mostrando lo mismo.
 */
describe('los pedidos salen de a pocos', () => {
  /** Cuenta cuántos hubo en vuelo a la vez, y devuelve el ítem transformado. */
  function espia(demora = 0) {
    let enVuelo = 0
    let pico = 0
    const hacer = async (n: number) => {
      enVuelo++
      pico = Math.max(pico, enVuelo)
      await new Promise((listo) => setTimeout(listo, demora))
      enVuelo--
      return n * 2
    }
    return { hacer, pico: () => pico }
  }

  it('nunca hay más de los permitidos en vuelo', async () => {
    const items = Array.from({ length: 50 }, (_, i) => i)
    const { hacer, pico } = espia(1)
    await enTandas(items, 6, hacer)
    expect(pico()).toBe(6)
  })

  it('devuelve los resultados en el orden de la lista, no en el que fueron llegando', async () => {
    // Es lo que le permite a la pantalla aparear cada receta con su plato: el
    // primero de la lista tarda más que el último y aun así va primero.
    const items = [30, 20, 10, 0]
    const resultados = await enTandas(items, 2, async (ms) => {
      await new Promise((listo) => setTimeout(listo, ms))
      return ms
    })
    expect(resultados).toEqual([30, 20, 10, 0])
  })

  it('con menos items que el tope no inventa trabajo de más', async () => {
    const { hacer, pico } = espia(1)
    const resultados = await enTandas([1, 2], 6, hacer)
    expect(resultados).toEqual([2, 4])
    expect(pico()).toBe(2)
  })

  it('una lista vacía no pide nada', async () => {
    let llamadas = 0
    const resultados = await enTandas<number, number>([], 6, async (n) => {
      llamadas++
      return n
    })
    expect(resultados).toEqual([])
    expect(llamadas).toBe(0)
  })

  it('un pedido que falla puede resolverse sin voltear a los demás', async () => {
    // Es como lo usa la pantalla: el plato que falla se dibuja como "sin
    // receta" y los otros se muestran igual.
    const resultados = await enTandas([1, 2, 3], 2, async (n) =>
      n === 2 ? Promise.reject(new Error('403')).catch(() => null) : n,
    )
    expect(resultados).toEqual([1, null, 3])
  })
})
