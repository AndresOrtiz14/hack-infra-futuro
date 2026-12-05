import { describe, expect, it } from 'vitest'
import { faltanLosImprescindibles, foliosQueNecesita } from './folios'

/**
 * QUÉ FOLIOS TIENE QUE PEDIR ESTE NEGOCIO.
 *
 * Los folios se piden POR DOCUMENTO, y eso no se sabe hasta que se cae: el
 * comerciante pide los de boleta, ve que funciona, y descubre que no puede
 * emitir factura el día que un cliente se la pide en el mostrador.
 */
describe('Los folios que necesita un negocio', () => {
  const codigos = (negocio = {}) => foliosQueNecesita(negocio).map((f) => f.codigo)

  it('la boleta y la nota de crédito son imprescindibles para cualquiera', () => {
    const imprescindibles = foliosQueNecesita()
      .filter((f) => f.necesidad === 'siempre')
      .map((f) => f.codigo)

    expect(imprescindibles).toEqual([39, 61])
  })

  it('la guía de despacho aparece solo si el negocio despacha', () => {
    expect(codigos()).not.toContain(52)
    expect(codigos({ usaRemitos: true })).toContain(52)
  })

  it('la factura sale siempre en la lista, porque se la van a pedir', () => {
    expect(codigos()).toContain(33)
  })

  it('AVISA DE LOS QUE FALTAN, no de los que ya tiene', () => {
    // Con folios de boleta cargados, lo que queda pendiente es la nota de
    // crédito: la que hace falta el sábado que alguien viene a devolver algo.
    const faltan = faltanLosImprescindibles(foliosQueNecesita(), new Map([[39, 200]]))

    expect(faltan.map((f) => f.codigo)).toEqual([61])
  })

  it('quedarse en cero cuenta como no tenerlos', () => {
    const faltan = faltanLosImprescindibles(foliosQueNecesita(), new Map([[39, 0], [61, 0]]))

    expect(faltan.map((f) => f.codigo)).toEqual([39, 61])
  })

  it('con todo cargado no queda nada por avisar', () => {
    const faltan = faltanLosImprescindibles(foliosQueNecesita(), new Map([[39, 50], [61, 10]]))

    expect(faltan).toEqual([])
  })
})
