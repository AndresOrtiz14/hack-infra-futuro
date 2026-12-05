import { describe, expect, it } from 'vitest'
import { nombreDelRubro, queCambiaAlCambiarDeRubro, rubrosParaCambiar } from './cambio-de-rubro'

describe('rubrosParaCambiar', () => {
  it('ofrece los rubros del alta, sin el restaurant', () => {
    const codigos = rubrosParaCambiar('almacen').map((r) => r.codigo)
    expect(codigos).toContain('almacen')
    expect(codigos).toContain('panaderia')
    expect(codigos).not.toContain('restaurant')
  })

  it('un negocio que todavía dice restaurant ve su rubro en la lista', () => {
    const codigos = rubrosParaCambiar('restaurant').map((r) => r.codigo)
    expect(codigos).toContain('restaurant')
  })

  it('un rubro que la pantalla no nombra aparece con su código, sin repetirse', () => {
    const opciones = rubrosParaCambiar('ferreteria')
    expect(opciones.filter((r) => r.codigo === 'ferreteria')).toEqual([{ codigo: 'ferreteria', nombre: 'ferreteria' }])
  })

  it('son los cuatro rubros del 24-10-2026', () => {
    expect(rubrosParaCambiar('almacen').map((r) => r.nombre)).toEqual([
      'Almacén, minimarket o verdulería',
      'Botillería',
      'Panadería',
      'Mayorista o distribuidora',
    ])
  })
})

describe('queCambiaAlCambiarDeRubro', () => {
  it('elegir el mismo no cambia nada', () => {
    expect(queCambiaAlCambiarDeRubro('almacen', 'almacen')).toBeNull()
  })

  it('dice de cuál a cuál, y avisa las palabras, el color, los módulos y lo que no se toca', () => {
    const lineas = queCambiaAlCambiarDeRubro('botilleria', 'panaderia')!
    expect(lineas[0]).toBe('Tu negocio pasa de botillería a panadería.')
    const todo = lineas.join(' ')
    expect(todo).toMatch(/nombres del menú/)
    expect(todo).toMatch(/color/)
    expect(todo).toMatch(/módulos/i)
    expect(todo).toMatch(/no se tocan/)
  })

  it('nombra el rubro por su nombre', () => {
    expect(nombreDelRubro('botilleria')).toBe('Botillería')
  })
})
