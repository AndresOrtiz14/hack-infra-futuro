import { afterEach, describe, expect, it, vi } from 'vitest'
import { disponibilidadSubdominio, EsperaParaComprobarError, SinConexionError } from '../api/config'
import { PAUSA_ANTES_DE_COMPROBAR_MS, siNoSePudoComprobar } from './registro'

/**
 * EN EL REGISTRO, QUIEN ESCRIBE DESPACIO NO PUEDE QUEDAR CON EL BOTÓN APAGADO.
 *
 * La dirección se comprobaba en cada pausa de medio segundo y pasaba el límite
 * de consultas del servidor. El 429 se tragaba en silencio: no salía "Está
 * libre" ni ningún aviso, y "Crear mi negocio" quedaba gris para siempre.
 */
function servidor(status: number, retryAfter: string | null) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: status < 400,
      status,
      headers: { get: (h: string) => (h === 'Retry-After' ? retryAfter : null) },
      json: async () => ({ estado: 'libre' }),
    })),
  )
}

describe('comprobar la dirección del registro', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('EL SERVIDOR PIDE ESPERAR: se reconoce, con los segundos que pidió', async () => {
    servidor(429, '30')
    const error = await disponibilidadSubdominio('losaromos').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(EsperaParaComprobarError)
    expect(siNoSePudoComprobar(error)).toEqual({
      mensaje: 'Estamos comprobando muchas direcciones seguidas. Espera unos segundos y la comprobamos sola.',
      reintentarEnMs: 30_000,
    })
  })

  it('sin los segundos, espera 20; y nunca menos de 5 ni más de un minuto', () => {
    expect(siNoSePudoComprobar(new EsperaParaComprobarError(Number.NaN)).reintentarEnMs).toBe(20_000)
    expect(siNoSePudoComprobar(new EsperaParaComprobarError(1)).reintentarEnMs).toBe(5_000)
    expect(siNoSePudoComprobar(new EsperaParaComprobarError(600)).reintentarEnMs).toBe(60_000)
  })

  it('sin conexión o con otro error también dice algo y vuelve a probar', () => {
    expect(siNoSePudoComprobar(new SinConexionError()).mensaje).toMatch(/conexión/)
    expect(siNoSePudoComprobar(new Error('x')).reintentarEnMs).toBeGreaterThan(0)
  })

  it('espera a que termine de escribir, no medio segundo', () => {
    expect(PAUSA_ANTES_DE_COMPROBAR_MS).toBeGreaterThanOrEqual(1000)
  })

  it('una dirección que se pudo comprobar sigue llegando igual', async () => {
    servidor(200, null)
    await expect(disponibilidadSubdominio('losaromos')).resolves.toBe('libre')
  })
})
