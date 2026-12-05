import { describe, expect, it } from 'vitest'
import { hayCambiosEnModulos } from './modulos-con-cambios'

describe('hayCambiosEnModulos', () => {
  it('DESPUÉS DE GUARDAR BIEN, ya no hay cambios sin guardar', () => {
    const marcados = new Set(['ventas', 'fiado'])
    // Lo que quedó guardado es lo que estaba marcado al apretar Guardar.
    const guardados = new Set(marcados)
    expect(hayCambiosEnModulos(guardados, marcados)).toBe(false)
  })

  it('prender o apagar un módulo es un cambio', () => {
    expect(hayCambiosEnModulos(new Set(['ventas']), new Set(['ventas', 'fiado']))).toBe(true)
    expect(hayCambiosEnModulos(new Set(['ventas', 'fiado']), new Set(['ventas']))).toBe(true)
    expect(hayCambiosEnModulos(new Set(['ventas']), new Set(['fiado']))).toBe(true)
  })

  it('prender y volver a apagar lo mismo no es un cambio', () => {
    expect(hayCambiosEnModulos(new Set(['ventas']), new Set(['ventas']))).toBe(false)
  })
})
