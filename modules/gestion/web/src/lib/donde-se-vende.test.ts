import { describe, expect, it } from 'vitest'
import { avisoDeApagado, avisoDeApagadoDelCodigo, sinLosApagados } from './donde-se-vende'

const coca = { id: 'c', nombre: 'Coca 1,5', codigo: '780' }
const fanta = { id: 'f', nombre: 'Fanta 1,5', codigo: '781' }

describe('Lo que no se vende en este local', () => {
  it('el mostrador y el conteo no muestran lo apagado', () => {
    expect(sinLosApagados([coca, fanta], ['f'])).toEqual([coca])
    expect(sinLosApagados([coca, fanta], [])).toEqual([coca, fanta])
  })

  it('la pistola sobre un producto apagado avisa, en vez de ofrecer cargarlo de nuevo', () => {
    expect(avisoDeApagado([coca, fanta], ['f'], (p) => p.codigo === '781')).toBe(
      'Fanta 1,5 no se vende en este local. Si quieres venderlo acá, préndelo en su ficha, en Productos.',
    )
    expect(avisoDeApagado([coca, fanta], ['f'], (p) => p.codigo === '999')).toBeNull()
  })

  it('avisa con cualquier código del apagado: el alternativo, su gemelo UPC y el de su six-pack (revisión del 24-10)', () => {
    const cerveza = {
      id: 'e',
      nombre: 'Escudo lata',
      codigo: '7802100000005',
      codigosAlternativos: ['012345678905'],
      presentaciones: [
        { id: 's', nombre: 'Six-pack', equivalencia: 6, precio: null, precioDeVenta: 6000, codigo: '7802100000012', codigos: ['7802100000012'], paraVender: true, paraComprar: false },
      ],
    }
    const aviso = 'Escudo lata no se vende en este local. Si quieres venderlo acá, préndelo en su ficha, en Productos.'
    expect(avisoDeApagadoDelCodigo([cerveza], ['e'], '7802100000012')).toBe(aviso)
    expect(avisoDeApagadoDelCodigo([cerveza], ['e'], '0012345678905')).toBe(aviso)
    expect(avisoDeApagadoDelCodigo([cerveza], ['e'], '7802100000005')).toBe(aviso)
    expect(avisoDeApagadoDelCodigo([cerveza], [], '7802100000012')).toBeNull()
    expect(avisoDeApagadoDelCodigo([cerveza], ['e'], '')).toBeNull()
  })
})
