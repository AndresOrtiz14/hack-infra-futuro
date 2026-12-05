import { describe, expect, it } from 'vitest'
import { montoPropuestoAlAbrir } from './apertura-de-caja'
import { montoSugeridoAlAbrir } from './caja-simple'
import {
  NO_PUEDES_DEJAR_MAS,
  lineaDeLoQueTeLlevas,
  loQueTeLlevas,
  montoParaDejarPropuesto,
  seLlevoAlCerrar,
} from './lo-que-dejas-para-manana'

// Auditoría del 03-11-2026 (U07): se cerró contando $39.700, se dejaron los
// $20.000 de sencillo de siempre y al abrir salió un faltante de $21.190.
describe('cuánto dejas para mañana', () => {
  it('propone dejar lo mismo con que se abrió el turno', () => {
    expect(montoParaDejarPropuesto({ contado: 39700, fondoFijo: null, conCuantoSeAbrio: 20000 })).toBe(20000)
  })

  it('con fondo fijo, propone el fondo fijo', () => {
    expect(montoParaDejarPropuesto({ contado: 39700, fondoFijo: 15000, conCuantoSeAbrio: 20000 })).toBe(15000)
  })

  it('sin saber con cuánto se abrió, propone dejar lo contado entero', () => {
    expect(montoParaDejarPropuesto({ contado: 39700, fondoFijo: null, conCuantoSeAbrio: null })).toBe(39700)
  })

  it('nunca propone dejar más de lo contado', () => {
    expect(montoParaDejarPropuesto({ contado: 12000, fondoFijo: null, conCuantoSeAbrio: 20000 })).toBe(12000)
  })

  it('te llevas lo contado menos lo que dejas', () => {
    expect(loQueTeLlevas(39700, 20000)).toEqual({ dejaEnCajon: 20000, teLlevas: 19700, error: null, sePuedeCerrar: true })
    expect(lineaDeLoQueTeLlevas(19700)).toBe('Te llevas $19.700')
  })

  it('no deja cerrar si dejas más de lo que contaste', () => {
    const r = loQueTeLlevas(39700, 50000)
    expect(r.sePuedeCerrar).toBe(false)
    expect(r.error).toBe(NO_PUEDES_DEJAR_MAS)
    expect(r.error).toBe('No puedes dejar más de lo que contaste')
  })

  it('con el campo en blanco queda todo en el cajón', () => {
    expect(loQueTeLlevas(39700, null)).toMatchObject({ dejaEnCajon: 39700, teLlevas: 0, sePuedeCerrar: true })
    expect(lineaDeLoQueTeLlevas(0)).toBe('No te llevas nada: queda todo en el cajón')
  })

  it('sin lo contado no se cierra', () => {
    expect(loQueTeLlevas(null, 20000).sePuedeCerrar).toBe(false)
  })
})

describe('al abrir se propone lo que quedó, no lo contado', () => {
  const cierre = { id: 'c-1', estado: 'cerrado', resumen: { saldoFinal: 39700 } }
  const kardex = [
    { referenciaId: 'retiro-al-cerrar:c-1', delta: -19700 },
    { referenciaId: 'retiro-al-cerrar:otro', delta: -5000 },
    { referenciaId: null, delta: 1000 },
  ]

  it('lo que se llevó al cerrar sale del kardex, solo de ese cierre', () => {
    expect(seLlevoAlCerrar(cierre, kardex)).toBe(19700)
    expect(seLlevoAlCerrar(null, kardex)).toBe(0)
  })

  it('la caja completa propone los $20.000 que quedaron', () => {
    expect(montoPropuestoAlAbrir([cierre], null, seLlevoAlCerrar(cierre, kardex))).toBe(20000)
  })

  it('la caja simple propone los $20.000 que quedaron', () => {
    expect(montoSugeridoAlAbrir(cierre, seLlevoAlCerrar(cierre, kardex))).toBe(20000)
  })

  it('sin retiro al cerrar, sigue proponiendo lo contado', () => {
    expect(montoPropuestoAlAbrir([cierre], null, seLlevoAlCerrar(cierre, []))).toBe(39700)
  })
})
