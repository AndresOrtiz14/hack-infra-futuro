import { describe, expect, it } from 'vitest'
import { enfocarBuscadorTrasAgregar, enfocarPrimerCampoAlAbrir, hayTecladoFisico } from './foco-tactil'

describe('foco en pantallas táctiles', () => {
  it('con dedo no hay teclado físico; con mouse sí', () => {
    expect(hayTecladoFisico((q) => ({ matches: q === '(pointer: coarse)' }))).toBe(false)
    expect(hayTecladoFisico(() => ({ matches: false }))).toBe(true)
    expect(hayTecladoFisico(undefined)).toBe(true)
  })

  it('tocar un azulejo en la tablet no abre el teclado', () => {
    expect(enfocarBuscadorTrasAgregar({ conTeclado: false, buscando: '' })).toBe(false)
  })

  it('si se estaba buscando o escaneando, el cursor vuelve al buscador aunque sea táctil', () => {
    expect(enfocarBuscadorTrasAgregar({ conTeclado: false, buscando: 'fideos' })).toBe(true)
    expect(enfocarBuscadorTrasAgregar({ conTeclado: false, buscando: '7801234567890' })).toBe(true)
  })

  it('con teclado físico el cursor siempre vuelve, para la siguiente lectura de la pistola', () => {
    expect(enfocarBuscadorTrasAgregar({ conTeclado: true, buscando: '' })).toBe(true)
  })

  it('una ficha abierta en la tablet no pone el cursor en el primer campo', () => {
    expect(enfocarPrimerCampoAlAbrir(false)).toBe(false)
    expect(enfocarPrimerCampoAlAbrir(true)).toBe(true)
  })
})
