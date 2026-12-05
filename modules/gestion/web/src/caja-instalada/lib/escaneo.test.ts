import { describe, expect, it } from 'vitest'
import { codigosDe, parseEntrada, queEntro } from './escaneo'

const leche = { id: 'leche', codigo: '7801234567890', codigosAlternativos: ['780000000001'] }
const platano = { id: 'platano', codigo: '01234' }
const cerveza = {
  id: 'cerveza',
  codigo: '7800000000470',
  presentaciones: [
    { id: 'six', nombre: 'Six-pack', equivalencia: 6, precio: 5990, precioDeVenta: 5990, codigo: '7800000006000', codigos: ['7800000006000'] },
  ],
}
const productos = [leche, platano, cerveza]
const sinBalanza = { formato: null, prefijo: 2 as const }
const conBalanzaDePeso = { formato: 'peso' as const, prefijo: 2 as const }

describe('lo que entra por el buscador de la caja', () => {
  it('la cantidad delante: "3*leche", "3 leche" y "1,5 queso"', () => {
    expect(parseEntrada('3*leche')).toEqual({ qty: 3, term: 'leche', dicha: true })
    expect(parseEntrada('3 leche')).toEqual({ qty: 3, term: 'leche', dicha: true })
    expect(parseEntrada('1,5 queso')).toEqual({ qty: 1.5, term: 'queso', dicha: true })
  })

  it('un código de barras puro no se lee como cantidad', () => {
    expect(parseEntrada('7801234567890')).toEqual({ qty: 1, term: '7801234567890', dicha: false })
  })

  it('encuentra por el código principal, por los alternativos y por el gemelo UPC', () => {
    expect(codigosDe(leche)).toContain('7801234567890')
    expect(codigosDe(leche)).toContain('0780000000001')
    expect(queEntro('0780000000001', productos, sinBalanza)).toMatchObject({ tipo: 'producto', producto: leche, porCodigo: true })
  })

  it('con la cantidad delante del código entran esas unidades', () => {
    expect(queEntro('3*7801234567890', productos, sinBalanza)).toMatchObject({ tipo: 'producto', producto: leche, cantidad: 3, dicha: true })
  })

  it('LA ETIQUETA DE LA BALANZA va antes que nada: trae el producto y el peso', () => {
    const r = queEntro('2001234008426', productos, conBalanzaDePeso)
    expect(r).toMatchObject({ tipo: 'balanza', producto: platano })
    if (r.tipo === 'balanza') expect(r.etiqueta.peso).toBe(0.842)
  })

  it('una etiqueta de un producto que no está se dice, no se toma por otro', () => {
    expect(queEntro('2001234008426', [leche], conBalanzaDePeso)).toEqual({ tipo: 'balanza-sin-producto', codigo: '01234' })
  })

  it('el código del six-pack entra como six-pack, no como una lata', () => {
    expect(queEntro('2*7800000006000', productos, sinBalanza)).toMatchObject({ tipo: 'presentacion', producto: cerveza, cuantas: 2 })
  })

  it('sin código exacto entra la fila marcada de la lista corta', () => {
    expect(queEntro('lech', productos, sinBalanza, [cerveza, leche], 1)).toMatchObject({ tipo: 'producto', producto: leche, porCodigo: false })
  })

  it('lo que no está se dice con lo escrito, y lo vacío no hace nada', () => {
    expect(queEntro('pan amasado', productos, sinBalanza)).toEqual({ tipo: 'no-encontrado', termino: 'pan amasado' })
    expect(queEntro('   ', productos, sinBalanza)).toEqual({ tipo: 'nada' })
  })
})
