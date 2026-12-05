import { describe, expect, it } from 'vitest'
import { circuitosQueSeOfrecen } from './circuito-de-despacho'

/**
 * #126 (revisión del 28-11-2026): con guía, el pedido queda entregado al salir
 * el camión, desaparece de la lista y no se puede anular ni repartir otro día.
 * Se esconde hasta arreglarlo.
 */
describe('el reparto con guía queda escondido', () => {
  it('al negocio que no lo usa no se le ofrece', () => {
    expect(circuitosQueSeOfrecen('al_entregar')).toEqual(['al_entregar'])
    expect(circuitosQueSeOfrecen(null)).toEqual(['al_entregar'])
    expect(circuitosQueSeOfrecen(undefined)).toEqual(['al_entregar'])
  })

  it('al que ya lo tiene elegido se le muestran las dos, para que pueda salir', () => {
    expect(circuitosQueSeOfrecen('con_guia')).toEqual(['al_entregar', 'con_guia'])
  })
})
