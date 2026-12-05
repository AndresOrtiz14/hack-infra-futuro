import { describe, expect, it } from 'vitest'
import { bordesConMas, muestraLosItems } from './menu-lateral'

describe('los grupos del menú lateral', () => {
  it('abierto muestra sus ítems y plegado no', () => {
    expect(muestraLosItems({ plegado: false, angosto: false })).toBe(true)
    expect(muestraLosItems({ plegado: true, angosto: false })).toBe(false)
  })

  it('en el menú angosto un grupo plegado igual muestra sus iconos: ahí no hay título que tocar para abrirlo', () => {
    expect(muestraLosItems({ plegado: true, angosto: true })).toBe(true)
  })
})

describe('el aviso de que queda menú fuera del borde', () => {
  it('si todo cabe, no avisa nada', () => {
    expect(bordesConMas({ scrollTop: 0, scrollHeight: 500, clientHeight: 500 })).toEqual({ arriba: false, abajo: false })
  })

  it('arriba de todo con más contenido, avisa abajo', () => {
    expect(bordesConMas({ scrollTop: 0, scrollHeight: 900, clientHeight: 500 })).toEqual({ arriba: false, abajo: true })
  })

  it('a mitad de camino avisa en los dos bordes, y al fondo solo arriba', () => {
    expect(bordesConMas({ scrollTop: 200, scrollHeight: 900, clientHeight: 500 })).toEqual({ arriba: true, abajo: true })
    expect(bordesConMas({ scrollTop: 400, scrollHeight: 900, clientHeight: 500 })).toEqual({ arriba: true, abajo: false })
  })

  it('el relleno del final no cuenta como contenido: el "Ver más" tapaba la última pantalla del menú', () => {
    // Con Proveedores abierto el menú quedaba a 12 px del fondo: el margen de abajo.
    expect(bordesConMas({ scrollTop: 905, scrollHeight: 1417, clientHeight: 500 })).toEqual({ arriba: true, abajo: false })
    expect(bordesConMas({ scrollTop: 10, scrollHeight: 900, clientHeight: 500 })).toEqual({ arriba: false, abajo: true })
  })
})
