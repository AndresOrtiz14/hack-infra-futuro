import { describe, expect, it } from 'vitest'
import { avisoAntesDePedir, cuantosFolios, leerCantidadDeFolios } from './pedir-folios'

/**
 * PEDIR FOLIOS NO SE DESHACE: el SII asigna el rango al confirmar. Lo que se
 * prueba acá es lo que pasa antes de apretar, que es lo único que se puede
 * corregir.
 */
describe('La cantidad de folios que se pide', () => {
  it('se lee como se escribe en Chile, con punto de miles', () => {
    expect(leerCantidadDeFolios('1.000')).toEqual({ cantidad: 1000, error: null })
    expect(leerCantidadDeFolios(' 250 ')).toEqual({ cantidad: 250, error: null })
  })

  it('no deja pedir cero, negativos, decimales ni texto', () => {
    for (const texto of ['0', '-5', '2,5', 'cien', '']) {
      expect(leerCantidadDeFolios(texto).cantidad).toBeNull()
    }
  })

  it('cuando no sirve, dice por qué', () => {
    expect(leerCantidadDeFolios('').error).toBe('Escribe cuántos folios necesitas')
    expect(leerCantidadDeFolios('2,5').error).toBe('La cantidad va en números enteros, sin decimales')
    expect(leerCantidadDeFolios('0').error).toBe('Pide al menos un folio')
  })
})

describe('El aviso antes de pedir', () => {
  it('dice cuántos, de qué documento y para qué RUT, con los miles como se leen acá', () => {
    const aviso = avisoAntesDePedir({ cantidad: 1000, nombreDelTipo: 'Boleta electrónica', rut: '10.932.507-4' })

    expect(aviso).toContain('1.000 folios de boleta electrónica para el RUT 10.932.507-4')
  })

  it('DICE QUE NO HAY VUELTA ATRÁS, que es lo que no se puede corregir después', () => {
    expect(avisoAntesDePedir({ cantidad: 100, nombreDelTipo: 'Boleta electrónica' })).toContain(
      'no se pueden devolver',
    )
  })

  it('sin RUT cargado no inventa uno', () => {
    expect(avisoAntesDePedir({ cantidad: 100, nombreDelTipo: 'Nota de crédito', rut: null })).toBe(
      'Vas a pedirle al SII 100 folios de nota de crédito. Una vez que el SII los entrega, no se pueden devolver.',
    )
  })

  it('un folio va en singular', () => {
    expect(cuantosFolios(1)).toBe('1 folio')
  })
})
