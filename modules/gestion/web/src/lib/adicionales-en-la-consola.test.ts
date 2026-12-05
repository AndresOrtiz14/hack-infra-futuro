import { describe, expect, it } from 'vitest'
import { adicionalesParaEscribir, adicionalesParaMandar, cambianLosAdicionales } from './adicionales-en-la-consola'

describe('adicionales a mano desde la consola (#157)', () => {
  it('arranca con lo que tiene hoy, o con ceros si el servidor no lo dijo', () => {
    expect(adicionalesParaEscribir({ sucursales: 1, usuarios: 2, packs: 0 })).toEqual({ sucursales: '1', usuarios: '2', packs: '0' })
    expect(adicionalesParaEscribir(undefined)).toEqual({ sucursales: '0', usuarios: '0', packs: '0' })
  })

  it('manda enteros de 0 a 999, y vacío es 0', () => {
    expect(adicionalesParaMandar({ sucursales: '1', usuarios: '', packs: ' 2 ' })).toEqual({ sucursales: 1, usuarios: 0, packs: 2 })
  })

  it('no manda nada si un número no sirve', () => {
    expect(adicionalesParaMandar({ sucursales: '-1', usuarios: '0', packs: '0' })).toBeNull()
    expect(adicionalesParaMandar({ sucursales: '1,5', usuarios: '0', packs: '0' })).toBeNull()
    expect(adicionalesParaMandar({ sucursales: '1000', usuarios: '0', packs: '0' })).toBeNull()
  })

  it('sabe si cambia algo, y sin saber lo de hoy deja guardar', () => {
    const hoy = { sucursales: 1, usuarios: 0, packs: 0 }
    expect(cambianLosAdicionales(hoy, { ...hoy })).toBe(false)
    expect(cambianLosAdicionales(hoy, { ...hoy, packs: 1 })).toBe(true)
    expect(cambianLosAdicionales(undefined, hoy)).toBe(true)
  })
})
