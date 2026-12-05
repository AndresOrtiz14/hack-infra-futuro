import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../api/boletas', () => ({
  boletasApi: { enviosSinRespuesta: () => Promise.resolve([]), reconsultarEnvio: vi.fn() },
}))

const envio = {
  sobreId: 's1',
  tipoSobre: 'boleta' as const,
  enviadoEn: '2026-10-19T17:05:00.000Z',
  cantidadDocumentos: 3,
  trackId: '123456',
  ultimaConsultaEn: null,
  documentos: [],
}

/**
 * UN ENVÍO SIN RESPUESTA, DIBUJADO. "Volver a consultar" se ofrece siempre
 * (R2.7 del repaso fiscal): en los envíos en revisión (VOF, 106, una respuesta
 * que no se pudo leer) era la única salida, y R1.5 lo había sacado.
 */
describe('Un envío que el SII no respondió', () => {
  const dibujar = async (glosa: string | null, extra: Record<string, unknown> = {}) => {
    const { FilaDeEnvioSinRespuesta } = await import('./EnviosSinRespuesta')
    return renderToStaticMarkup(
      createElement(FilaDeEnvioSinRespuesta, {
        envio: { ...envio, glosa },
        consultando: null,
        alVolverAConsultar: () => {},
        ...extra,
      }),
    )
  }

  it('si el SII contestó pero ya no está en revisión, dice lo que contestó y ofrece "Volver a consultar" como botón secundario', async () => {
    const html = await dibujar('VOF: envío en revisión')
    expect(html).toContain('El SII contestó &quot;VOF: envío en revisión&quot;: revísalo en el sitio del SII.')
    expect(html).toMatch(/<button[^>]*class="[^"]*border-linea bg-white[^"]*"[^>]*>Volver a consultar<\/button>/)
  })

  it('si el SII no contestó, ofrece "Volver a consultar" igual que antes', async () => {
    const html = await dibujar(null)
    expect(html).not.toContain('El SII contestó')
    expect(html).toContain('Volver a consultar')
    expect(html).not.toContain('Revisar con el SII')
  })

  // F5.5 del ciclo fiscal (03-12-2026): el envío en revisión tiene salida.
  it('en revisión, ofrece "Revisar con el SII" en vez de "Volver a consultar"', async () => {
    const html = await dibujar('106: el RUT que firma no tiene permiso de envío', { puedeRevisar: true })
    expect(html).toContain('Revisar con el SII')
    expect(html).not.toContain('Volver a consultar')
  })

  it('al revisar, las dos salidas: no llegó o sí llegó', async () => {
    const html = await dibujar('VOF', { puedeRevisar: true, revisandoAlAbrir: true })
    expect(html).toContain('No llegó, volver a enviar')
    expect(html).toContain('Sí llegó, volver a consultar')
  })
})
