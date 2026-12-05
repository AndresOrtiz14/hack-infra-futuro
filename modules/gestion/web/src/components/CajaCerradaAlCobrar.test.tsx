import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * "LA CAJA ESTÁ CERRADA", LA VENTANA DE VENDER, DIBUJADA DE VERDAD (hallazgo B
 * de la revisión del 30-11).
 *
 * Quien no es administrador no ve el saldo (llega `null`), y el campo venía con
 * "0" escrito: un Enter abría la caja en $0 y el faltante se le cargaba al que
 * cerró anoche.
 */

let esAdmin = false
vi.mock('../lib/auth', () => ({ useAuth: () => ({ user: { esAdmin } }) }))

async function dibujar(saldo: number | null): Promise<string> {
  const { CajaCerradaAlCobrar } = await import('./CajaCerradaAlCobrar')
  return renderToStaticMarkup(
    createElement(CajaCerradaAlCobrar, {
      cuenta: { id: 'caja-1', nombre: 'Caja', tipo: 'caja', saldo, activa: true } as never,
      puedeAbrirla: true,
      onAbierta: () => {},
      onCobrarSinAbrir: () => {},
      onClose: () => {},
    }),
  )
}

/** El botón de abrir: su etiqueta y si está apagado. */
function botonDeAbrir(html: string): string {
  const m = html.match(/<button[^>]*type="submit"[^>]*>[^<]*<\/button>/)
  if (!m) throw new Error('no está el botón de abrir')
  return m[0]
}

describe('abrir la caja desde Vender', () => {
  beforeEach(() => {
    esAdmin = false
  })

  it('a ciegas el campo llega vacío y no se puede abrir sin escribir lo contado', async () => {
    const html = await dibujar(null)
    expect(html).not.toMatch(/value="0"/)
    expect(botonDeAbrir(html)).toMatch(/disabled=""/)
  })

  it('el administrador lo ve escrito con lo anotado y puede abrir de un toque', async () => {
    esAdmin = true
    const html = await dibujar(30000)
    expect(html).toMatch(/value="30\.000"/)
    expect(botonDeAbrir(html)).not.toMatch(/disabled=""/)
  })
})
