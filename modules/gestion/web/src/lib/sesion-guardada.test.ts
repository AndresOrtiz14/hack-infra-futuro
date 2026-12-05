import { afterEach, describe, expect, it, vi } from 'vitest'
import { haySesionGuardada } from './sesion-guardada'

/** Un localStorage de mentira que contesta lo que diga la prueba. */
function conAlmacenamiento(getItem: (clave: string) => string | null) {
  vi.stubGlobal('localStorage', { getItem, setItem: () => {}, removeItem: () => {} })
}

describe('haySesionGuardada', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('con la sesión guardada, sí', () => {
    conAlmacenamiento((clave) => (clave === 'gestio.accessToken' ? 'un-token' : null))
    expect(haySesionGuardada()).toBe(true)
  })

  it('sin sesión, o con una vacía, no', () => {
    conAlmacenamiento(() => null)
    expect(haySesionGuardada()).toBe(false)
    conAlmacenamiento(() => '')
    expect(haySesionGuardada()).toBe(false)
  })

  it('si el navegador no deja leer el almacenamiento, es como no tener sesión', () => {
    conAlmacenamiento(() => {
      throw new Error('SecurityError')
    })
    expect(haySesionGuardada()).toBe(false)
  })
})
