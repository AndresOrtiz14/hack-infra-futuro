import { describe, expect, it } from 'vitest'
import type { LocalActivo } from '../api/sucursales'
import { archivoDelLibroDeVentas, avisoDelLibroDelLocal } from './libro-del-local'

const dos = [
  { id: 'centro', nombre: 'Centro' },
  { id: 'norte', nombre: 'Local Ñuñoa' },
] as LocalActivo['disponibles']
const enUno = (cambios: Partial<LocalActivo> = {}): LocalActivo => ({
  alcance: 'una',
  sucursalId: 'norte',
  puedeElegir: true,
  puedeVerTodos: true,
  disponibles: dos,
  ...cambios,
})

/**
 * #62 (revisión del 28-11-2026): parado en un local, el libro de ventas traía
 * solo ese local sin decirlo, y el de compras el negocio entero.
 */
describe('el libro de ventas dice de qué local es', () => {
  it('parado en un local, lo dice y explica cómo bajar el del negocio', () => {
    expect(avisoDelLibroDelLocal(enUno(), 'Local Ñuñoa')).toBe(
      'El libro de ventas trae solo lo vendido en Local Ñuñoa. El de compras trae el negocio entero. ' +
        'Para el de todo el negocio, elige "Todos los locales" arriba.',
    )
  })

  it('a quien no puede ver todos los locales no le ofrece lo que no puede', () => {
    expect(avisoDelLibroDelLocal(enUno({ puedeVerTodos: false }), 'Centro')).toBe(
      'El libro de ventas trae solo lo vendido en Centro. El de compras trae el negocio entero.',
    )
  })

  it('mirando todos los locales, o con un solo local, no hay nada que decir', () => {
    expect(avisoDelLibroDelLocal(enUno({ alcance: 'consolidado', sucursalId: null }), 'Todos los locales')).toBeNull()
    expect(avisoDelLibroDelLocal(enUno({ disponibles: dos.slice(0, 1) }), 'Centro')).toBeNull()
    expect(avisoDelLibroDelLocal(null, '')).toBeNull()
  })

  it('el archivo lleva el nombre del local, sin tildes ni espacios', () => {
    expect(archivoDelLibroDeVentas('libro-ventas-2026-10-01-a-2026-10-31', enUno(), 'Local Ñuñoa')).toBe(
      'libro-ventas-2026-10-01-a-2026-10-31-local-nunoa',
    )
    expect(archivoDelLibroDeVentas('libro-ventas', null, '')).toBe('libro-ventas')
  })
})
