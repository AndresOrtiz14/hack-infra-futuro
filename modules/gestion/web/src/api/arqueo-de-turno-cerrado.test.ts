import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * EL ARQUEO DE UN TURNO QUE YA SE CERRÓ, contra un servidor simulado.
 *
 * Al confirmar el cierre, la Caja vuelve a pedir el arqueo del turno que acaba
 * de cerrar antes de enterarse de que ya no hay turno. El servidor contesta 404
 * con CIERRE_CAJA_NO_ENCONTRADO, y eso salía como la caja roja encima de un
 * cierre que sí quedó grabado: a don Claudio, en tres de sus ocho cierres del 12
 * al 17-10. Lo que se prueba es que ese caso vuelve como "no hay arqueo" y que
 * cualquier otro error sigue llegando a la pantalla.
 */

const almacen = new Map<string, string>()

type Respuesta = { status: number; cuerpo?: unknown }

function servidor(respuesta: Respuesta) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      const texto = respuesta.cuerpo === undefined ? '' : JSON.stringify(respuesta.cuerpo)
      return {
        ok: respuesta.status < 400,
        status: respuesta.status,
        text: async () => texto,
        json: async () => (texto ? JSON.parse(texto) : {}),
      } as unknown as Response
    }),
  )
}

describe('pedir el arqueo de un turno', () => {
  beforeEach(() => {
    almacen.clear()
    almacen.set('gestio.accessToken', 'token-de-prueba')
    almacen.set('gestio.refreshToken', 'renovacion')
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => almacen.get(k) ?? null,
      setItem: (k: string, v: string) => void almacen.set(k, v),
      removeItem: (k: string) => void almacen.delete(k),
    })
    vi.stubGlobal('window', { location: { href: '' } })
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('de un turno recién cerrado vuelve vacío, sin error que mostrar', async () => {
    servidor({
      status: 404,
      cuerpo: { statusCode: 404, code: 'CIERRE_CAJA_NO_ENCONTRADO', message: 'No encontramos ese cierre de caja.' },
    })
    const { cajaApi } = await import('./caja')

    await expect(cajaApi.arqueo('turno-recien-cerrado')).resolves.toBeNull()
  })

  it('de un turno abierto devuelve lo que debería haber en el cajón', async () => {
    servidor({ status: 200, cuerpo: { cierreId: 'turno-abierto', enCajon: 45850 } })
    const { cajaApi } = await import('./caja')

    const arqueo = await cajaApi.arqueo('turno-abierto')

    expect(arqueo?.enCajon).toBe(45850)
  })

  it('cualquier otro rechazo sigue llegando a la pantalla', async () => {
    servidor({ status: 403, cuerpo: { statusCode: 403, code: 'SIN_PERMISO', message: 'No tienes permiso para ver la caja.' } })
    const { cajaApi } = await import('./caja')

    await expect(cajaApi.arqueo('turno-abierto')).rejects.toThrow('No tienes permiso para ver la caja.')
  })
})
