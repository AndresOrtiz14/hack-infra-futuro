import { describe, expect, it } from 'vitest'
import { K_SUCURSAL } from '../api/client'
import { otraPestanaCambioElLocal } from './local-en-otra-pestana'

describe('otraPestanaCambioElLocal: una pestaña se entera cuando otra cambia de local', () => {
  it('otra pestaña se pasó a otro local: esta quedó atrasada', () => {
    expect(otraPestanaCambioElLocal({ key: K_SUCURSAL, newValue: 'norte' }, 'centro')).toBe(true)
  })

  it('también si se pasó a ver todos los locales, o si esta no tenía ninguno elegido', () => {
    expect(otraPestanaCambioElLocal({ key: K_SUCURSAL, newValue: 'consolidado' }, 'centro')).toBe(true)
    expect(otraPestanaCambioElLocal({ key: K_SUCURSAL, newValue: 'centro' }, null)).toBe(true)
  })

  it('el mismo local que esta ya tenía no cambia nada', () => {
    expect(otraPestanaCambioElLocal({ key: K_SUCURSAL, newValue: 'centro' }, 'centro')).toBe(false)
  })

  it('el local borrado es otra persona que entró o salió: lo resuelve la sesión', () => {
    expect(otraPestanaCambioElLocal({ key: K_SUCURSAL, newValue: null }, 'centro')).toBe(false)
  })

  it('otra cosa guardada (la sesión, el carrito) o el navegador vaciado entero no es un cambio de local', () => {
    expect(otraPestanaCambioElLocal({ key: 'gestio.accessToken', newValue: 'otro' }, 'centro')).toBe(false)
    expect(otraPestanaCambioElLocal({ key: null, newValue: null }, 'centro')).toBe(false)
  })
})
