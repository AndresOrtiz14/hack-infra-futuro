import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RespuestaConError, SinConexionError } from './errores'

const get = vi.fn()
vi.mock('./client', () => ({ http: { get: (...args: unknown[]) => get(...args), post: () => Promise.resolve(undefined) } }))

/**
 * CADA ESCANEO DE UN CÓDIGO QUE NO EXISTE YA NO VA AL SERVIDOR (#11 de la lista
 * del 29-11-2026). El servidor, si no lo tiene, le pregunta a Open Food Facts:
 * eso se repetía en cada escaneo del mismo producto.
 */
describe('consultar un código de barras', () => {
  // La memoria es del módulo, como en la pantalla: cada prueba usa su propio código.
  beforeEach(() => {
    get.mockReset()
  })

  it('el que el servidor no conoce no se vuelve a preguntar en el escaneo siguiente', async () => {
    const { codigosBarrasApi } = await import('./codigos-barras')
    get.mockRejectedValue(new RespuestaConError('No conocemos el código', 404, null))

    expect(await codigosBarrasApi.consultar('7801234567890')).toBeNull()
    expect(await codigosBarrasApi.consultar('7801234567890')).toBeNull()

    expect(get).toHaveBeenCalledTimes(1)
  })

  it('un corte de la red no se recuerda: el próximo escaneo vuelve a preguntar', async () => {
    const { codigosBarrasApi } = await import('./codigos-barras')
    get.mockRejectedValueOnce(new SinConexionError()).mockResolvedValueOnce({ ean: '7802950006636', nombre: 'Pan', marca: null, fuente: 'off' })

    expect(await codigosBarrasApi.consultar('7802950006636')).toBeNull()
    expect(await codigosBarrasApi.consultar('7802950006636')).toMatchObject({ nombre: 'Pan' })
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('al cargar un producto con ese código, se vuelve a preguntar', async () => {
    const { codigosBarrasApi } = await import('./codigos-barras')
    get.mockRejectedValue(new RespuestaConError('No conocemos el código', 404, null))
    await codigosBarrasApi.consultar('7801610001196')

    await codigosBarrasApi.registrar('7801610001196', 'Pan amasado')
    await codigosBarrasApi.consultar('7801610001196')

    expect(get).toHaveBeenCalledTimes(2)
  })
})
