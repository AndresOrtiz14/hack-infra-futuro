import { afterEach, describe, expect, it, vi } from 'vitest'
import { imprimirLaPagina, programaDeLaCaja } from './programa-de-la-caja'

function ventana(higestioCaja?: unknown) {
  const print = vi.fn()
  vi.stubGlobal('window', { print, higestioCaja })
  return print
}

afterEach(() => vi.unstubAllGlobals())

describe('imprimirLaPagina', () => {
  it('en el navegador abre el cuadro de siempre', async () => {
    const print = ventana()
    expect(programaDeLaCaja()).toBeNull()
    await imprimirLaPagina()
    expect(print).toHaveBeenCalledOnce()
  })

  it('en el programa sale directo, sin el cuadro', async () => {
    const imprimir = vi.fn().mockResolvedValue({ ok: true })
    const print = ventana({ imprimir })
    await imprimirLaPagina()
    expect(imprimir).toHaveBeenCalledOnce()
    expect(print).not.toHaveBeenCalled()
  })

  it('si no sale directo, abre el cuadro para que el papel no se pierda', async () => {
    const print = ventana({ imprimir: vi.fn().mockResolvedValue({ ok: false, motivo: 'Sin papel' }) })
    await imprimirLaPagina()
    expect(print).toHaveBeenCalledOnce()
  })

  it('si el programa falla, también', async () => {
    const print = ventana({ imprimir: vi.fn().mockRejectedValue(new Error('se cayó')) })
    await imprimirLaPagina()
    expect(print).toHaveBeenCalledOnce()
  })
})
