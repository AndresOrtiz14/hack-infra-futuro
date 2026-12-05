import { beforeEach, describe, expect, it } from 'vitest'
import { VIGENCIA_MS, claveDeMemoria, olvidarTodo, recordado, recordar } from './memoria-de-pantalla'

beforeEach(() => olvidarTodo())

describe('lo que una pantalla ya trajo', () => {
  it('devuelve lo último que se recordó', () => {
    recordar('a', [1, 2], 1000)
    recordar('a', [3], 2000)
    expect(recordado('a', 2500)).toEqual([3])
  })

  it('pasada la vigencia no muestra números viejos', () => {
    recordar('a', [1], 0)
    expect(recordado('a', VIGENCIA_MS)).toEqual([1])
    expect(recordado('a', VIGENCIA_MS + 1)).toBeNull()
  })

  it('lo que nadie usa hace rato se descarta primero', () => {
    for (let i = 0; i < 6; i++) recordar(`k${i}`, i, 0)
    recordar('k0', 'de nuevo', 0) // k0 vuelve a ser lo más reciente
    recordar('k6', 6, 0)
    expect(recordado('k1', 0)).toBeNull()
    expect(recordado('k0', 0)).toBe('de nuevo')
    expect(recordado('k6', 0)).toBe(6)
  })
})

describe('la clave de lo recordado', () => {
  it('separa empresa, persona y local', () => {
    const dueno = { tenantId: 't1', usuarioId: 'u1' }
    const cajero = { tenantId: 't1', usuarioId: 'u2' }
    expect(claveDeMemoria('stock', dueno, 'l1')).not.toBe(claveDeMemoria('stock', cajero, 'l1'))
    expect(claveDeMemoria('stock', dueno, 'l1')).not.toBe(claveDeMemoria('stock', dueno, 'l2'))
    expect(claveDeMemoria('stock', dueno, null)).not.toBe(claveDeMemoria('stock', dueno, 'consolidado'))
  })

  it('sin saber quién es no recuerda nada', () => {
    expect(claveDeMemoria('stock', null, 'l1')).toBeNull()
  })
})
