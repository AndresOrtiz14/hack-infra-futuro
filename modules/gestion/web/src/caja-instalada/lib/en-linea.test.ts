import { describe, expect, it } from 'vitest'
import { ErrorDelSistemaError, RespuestaConError, SinConexionError, TiempoAgotadoError } from '../../api/errores'
import { preguntarAlServidor } from './en-linea'

/**
 * HAY RED NO ES LO MISMO QUE HAY INTERNET (#19 de la lista del 29-11). Con el
 * wifi del local sin salida, o el servidor caído, la caja creía estar en línea,
 * mandaba la venta y se quedaba esperando. Antes de decidir, le pregunta al
 * servidor con un pedido corto y con tiempo límite.
 */
describe('la caja instalada le pregunta al servidor antes de decidir', () => {
  it('si contesta, está en línea y trae lo que dijo', async () => {
    expect(await preguntarAlServidor(() => Promise.resolve(true), 50)).toEqual({ contesto: true, valor: true })
  })

  it('si no contesta a tiempo, trabaja sin conexión', async () => {
    const nunca = () => new Promise<boolean>(() => {})
    expect(await preguntarAlServidor(nunca, 20)).toEqual({ contesto: false })
  })

  it('sin conexión, o con el proxy diciendo que el servidor está caído, tampoco', async () => {
    for (const error of [new SinConexionError(), new TiempoAgotadoError(), new TypeError('Failed to fetch'), new ErrorDelSistemaError(502), new ErrorDelSistemaError(503), new ErrorDelSistemaError(504)]) {
      expect(await preguntarAlServidor(() => Promise.reject(error), 50)).toEqual({ contesto: false })
    }
  })

  it('un error del servidor es una respuesta: está en línea, aunque no se sepa el dato', async () => {
    const r1 = await preguntarAlServidor(() => Promise.reject(new RespuestaConError('No', 403, { code: 'X' })), 50)
    const r2 = await preguntarAlServidor(() => Promise.reject(new ErrorDelSistemaError(500)), 50)
    expect(r1).toEqual({ contesto: true, valor: null })
    expect(r2).toEqual({ contesto: true, valor: null })
  })
})
