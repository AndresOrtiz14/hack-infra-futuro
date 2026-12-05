import { describe, expect, it } from 'vitest'
import { candadoAnotado } from './candado'

/* UNA SOLA PESTAÑA SUBE A LA VEZ: el candado anotado, para cuando no hay Web Locks. */

function almacen() {
  const datos = new Map<string, string>()
  return {
    getItem: (k: string) => datos.get(k) ?? null,
    setItem: (k: string, v: string) => void datos.set(k, v),
    removeItem: (k: string) => void datos.delete(k),
    datos,
  }
}

describe('candadoAnotado', () => {
  it('mientras una pestaña sube, la otra no; al terminar se suelta', async () => {
    const a = almacen()
    const una = candadoAnotado(a, { dueno: 'una', ahora: () => 1_000 })
    const otra = candadoAnotado(a, { dueno: 'otra', ahora: () => 1_000 })
    let dentro: boolean | null = null
    expect(
      await una(async () => {
        dentro = await otra(async () => undefined)
      }),
    ).toBe(true)
    expect(dentro).toBe(false)
    expect(a.datos.size).toBe(0)
    expect(await otra(async () => undefined)).toBe(true)
  })

  it('el de una pestaña que se cerró sin soltarlo vence solo', async () => {
    const a = almacen()
    a.setItem('gestio.caja-instalada.subiendo', JSON.stringify({ dueno: 'muerta', vence: 500 }))
    const viva = candadoAnotado(a, { dueno: 'viva', ahora: () => 1_000 })
    expect(await viva(async () => undefined)).toBe(true)
  })
})
