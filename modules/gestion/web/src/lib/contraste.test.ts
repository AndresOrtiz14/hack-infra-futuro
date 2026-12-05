import { describe, expect, it } from 'vitest'
import { contraste, revisarAcento } from './contraste'

describe('contraste', () => {
  it('negro sobre blanco es el máximo', () => {
    expect(contraste('#000000', '#ffffff')).toBeCloseTo(21, 1)
  })

  it('un color contra sí mismo no contrasta nada', () => {
    expect(contraste('#0070f3', '#0070f3')).toBeCloseTo(1, 5)
  })

  it('da lo mismo el orden de los colores', () => {
    expect(contraste('#0070f3', '#ffffff')).toBeCloseTo(contraste('#ffffff', '#0070f3'), 5)
  })

  it('los grises del sistema pasan el mínimo de 4,5 sobre blanco', () => {
    // Es la razón por la que existe este módulo: el gris de apoyo estaba en
    // 2,5 y no se leía en la tablet de un local.
    expect(contraste('#556075', '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(contraste('#6a7281', '#ffffff')).toBeGreaterThanOrEqual(4.5)
  })
})

describe('revisarAcento', () => {
  it('el azul por defecto sirve para el botón de cobrar', () => {
    expect(revisarAcento('#0070f3').sirveParaBoton).toBe(true)
  })

  it('un amarillo canario NO sirve, y lo dice', () => {
    const veredicto = revisarAcento('#ffe600')
    expect(veredicto.sirveParaBoton).toBe(false)
    expect(veredicto.aviso).toContain('más oscuro')
  })

  it('un color al límite avisa que se va a leer justo', () => {
    const veredicto = revisarAcento('#8a8a8a')
    expect(veredicto.sirveParaBoton).toBe(false)
    expect(veredicto.aviso).toContain('justo')
  })

  it('cuando está bien no dice nada: no molesta al que eligió bien', () => {
    expect(revisarAcento('#1a2231').aviso).toBe('')
  })
})
