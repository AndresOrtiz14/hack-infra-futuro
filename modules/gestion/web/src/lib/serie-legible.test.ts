import { describe, expect, it } from 'vitest'
import { serieLegible } from './serie-legible'

describe('la serie de la máquina, legible', () => {
  it('el código de Mercado Pago se lee como modelo y los últimos cuatro', () => {
    expect(serieLegible('NEWLAND_N950__N950NCBA01862342')).toEqual({ modelo: 'N950', serie: 'terminada en 2342' })
  })

  it('una serie larga sin modelo se acorta igual', () => {
    expect(serieLegible('8701012151301191')).toEqual({ modelo: null, serie: 'terminada en 1191' })
  })

  it('una serie corta se muestra entera: acortarla no ahorra nada', () => {
    expect(serieLegible('TUU1234')).toEqual({ modelo: null, serie: 'serie TUU1234' })
  })
})
