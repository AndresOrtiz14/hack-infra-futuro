import { describe, expect, it } from 'vitest'
import { lecturaDelTope } from './tope-de-fiado'

describe('El tope de fiado al lado de la deuda', () => {
  it('con tope y lejos de él, lo muestra en gris', () => {
    expect(lecturaDelTope(7780, 30000)).toEqual({ texto: 'tope $30.000', tono: '' })
  })

  it('cerca del tope avisa en ámbar', () => {
    expect(lecturaDelTope(25000, 30000)).toEqual({ texto: 'cerca de su tope de $30.000', tono: 'text-alerta' })
  })

  it('en el tope o pasado, en rojo: el mostrador ya no le deja fiar', () => {
    expect(lecturaDelTope(30000, 30000)).toEqual({ texto: 'llegó a su tope de $30.000', tono: 'text-error' })
    expect(lecturaDelTope(41000, 30000)?.tono).toBe('text-error')
  })

  it('tope cero es que no se le fía', () => {
    expect(lecturaDelTope(5000, 0)).toEqual({ texto: 'no se le fía', tono: 'text-error' })
  })

  it('sin tope o sin deuda no dice nada', () => {
    expect(lecturaDelTope(7780, null)).toBeNull()
    expect(lecturaDelTope(0, 30000)).toBeNull()
  })
})
