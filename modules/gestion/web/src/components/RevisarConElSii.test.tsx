import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../api/boletas', () => ({ boletasApi: { enviosEnDuda: () => Promise.resolve([]), revisarEnvio: vi.fn() } }))

/**
 * "REVISAR CON EL SII", DIBUJADO: dice qué buscar allá (cuándo salió, qué
 * folios) y ofrece las dos respuestas, sin mandar nada hasta elegir una.
 */
describe('Revisar con el SII', () => {
  it('dice cuándo salió el envío y qué folios lleva, y pregunta si aparece en el SII', async () => {
    const { RevisarConElSiiModal } = await import('./RevisarConElSii')
    const html = renderToStaticMarkup(
      createElement(RevisarConElSiiModal, {
        envio: {
          sobreId: 's1',
          tipoSobre: 'boleta',
          enviadoEn: '2026-10-19T17:05:00.000Z',
          cantidadDocumentos: 2,
          documentos: [
            { tipoDte: 39, folio: 120, ventaId: 'v1' },
            { tipoDte: 39, folio: 121, ventaId: 'v2' },
          ],
        },
        onClose: () => {},
        onResuelto: () => {},
      }),
    )
    expect(html).toContain('19-10-2026 a las 14:05')
    expect(html).toContain('2 boletas (folios 120 y 121)')
    expect(html).toContain('Sí aparece en el SII')
    expect(html).toContain('No aparece en el SII')
    // Sin elegir, el botón de anotar está apagado.
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled/)
  })
})
