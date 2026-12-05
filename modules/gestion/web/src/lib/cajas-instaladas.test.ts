import { describe, expect, it } from 'vitest'
import type { CajaInstalada } from '../api/cajas-instaladas'
import { fechaHora } from './format'
import { botonDeAnular, codigoDeLaCaja, filaDeLaCaja, loQuePasaAlAnular, textoDeRangos, textoDelResultado } from './cajas-instaladas'

/*
 * LAS CAJAS INSTALADAS EN CONFIGURACIÓN (30-10-2026): lo que se lee de cada
 * caja y lo que avisa la confirmación antes de anular sus folios sin usar.
 */

const ID = '7f3a2b1c-0000-4000-8000-000000000001'

function caja(cambios: Partial<CajaInstalada> = {}): CajaInstalada {
  return {
    dispositivoId: ID,
    sucursalId: 'local-1',
    local: 'Casa matriz',
    apartados: 10,
    usados: 3,
    sinUsar: 7,
    anulados: 0,
    rangosSinUsar: [
      { tipoDte: 39, desde: 1201, hasta: 1202 },
      { tipoDte: 39, desde: 1204, hasta: 1205 },
      { tipoDte: 39, desde: 1207, hasta: 1209 },
    ],
    rangosAnulados: [],
    ultimoApartadoEn: '2026-10-28T13:00:00.000Z',
    ultimoUsoEn: '2026-10-30T17:05:00.000Z',
    ...cambios,
  }
}

describe('los rangos de folios', () => {
  it('junta con comas y la última con "y"', () => {
    expect(textoDeRangos(caja().rangosSinUsar)).toBe('1201 al 1202, 1204 al 1205 y 1207 al 1209')
  })

  it('un folio suelto va solo, y la exenta lo dice', () => {
    expect(textoDeRangos([{ tipoDte: 39, desde: 1204, hasta: 1204 }])).toBe('1204')
    expect(textoDeRangos([{ tipoDte: 41, desde: 5, hasta: 9 }])).toBe('5 al 9 (exenta)')
  })

  it('con muchos tramos escribe los primeros y cuántos más', () => {
    const rangos = [1, 3, 5, 7, 9, 11].map((n) => ({ tipoDte: 39, desde: n, hasta: n }))
    expect(textoDeRangos(rangos)).toBe('1, 3, 5, 7 y 2 tramos más')
    expect(textoDeRangos(rangos.slice(0, 5))).toBe('1, 3, 5, 7 y otro tramo')
    expect(textoDeRangos([])).toBe('')
  })
})

describe('la fila de una caja', () => {
  it('dice cuál es, dónde está, qué le queda y cuándo usó uno', () => {
    expect(codigoDeLaCaja(ID)).toBe('7F3A2B')
    expect(filaDeLaCaja(caja())).toEqual({
      titulo: 'Caja 7F3A2B',
      local: 'Casa matriz',
      sinUsar: '7 folios sin usar: 1201 al 1202, 1204 al 1205 y 1207 al 1209',
      usados: '3 usados',
      anulados: null,
      // La hora en la del computador: en Chile, 14:05.
      ultimoUso: `Usó uno por última vez el ${fechaHora('2026-10-30T17:05:00.000Z')}`,
    })
  })

  it('la caja que nunca usó un folio, ya anulada, sin local', () => {
    const fila = filaDeLaCaja(caja({ local: null, usados: 0, sinUsar: 0, anulados: 10, rangosSinUsar: [], ultimoUsoEn: null }))
    expect(fila).toMatchObject({
      local: 'Un local que ya no está',
      sinUsar: 'Sin folios sin usar',
      usados: 'Todavía no sube ninguna venta con sus folios',
      anulados: '10 anulados',
      ultimoUso: 'Apartó folios el 28-10-2026 y nunca usó uno',
    })
  })
})

describe('anular', () => {
  it('el botón dice cuántos, y sin folios sin usar no hay botón', () => {
    expect(botonDeAnular(caja())).toBe('Anular los 7 sin usar')
    expect(botonDeAnular(caja({ sinUsar: 1 }))).toBe('Anular el folio sin usar')
    expect(botonDeAnular(caja({ sinUsar: 0 }))).toBeNull()
  })

  it('la confirmación dice qué pasa con los folios, con las ventas sin subir y con el SII', () => {
    const texto = loQuePasaAlAnular(caja())
    expect(texto[0]).toBe(
      'Los 7 folios sin usar de la caja 7F3A2B (1201 al 1202, 1204 al 1205 y 1207 al 1209) quedan anulados y la caja ya no podrá usarlos.',
    )
    expect(texto[1]).toMatch(/ventas sin subir con esos folios, quedarán con problema/)
    expect(texto[2]).toMatch(/No se deshace/)
    expect(texto[2]).toMatch(/no hace ningún trámite en el SII/)
    expect(loQuePasaAlAnular(caja({ sinUsar: 1, rangosSinUsar: [{ tipoDte: 39, desde: 9, hasta: 9 }] }))[0]).toBe(
      'El folio sin usar de la caja 7F3A2B (9) queda anulado y la caja ya no podrá usarlo.',
    )
  })

  it('el resultado dice cuántos, cuáles y de qué día', () => {
    const r = { dispositivoId: ID, anulados: 7, rangos: caja().rangosSinUsar, dia: '2026-10-30', motivo: 'Apartado por una caja y no usado' }
    expect(textoDelResultado(r)).toBe(
      'Listo: se anularon 7 folios de la caja 7F3A2B (1201 al 1202, 1204 al 1205 y 1207 al 1209). Quedan anotados como anulados el 30-10-2026.',
    )
    expect(textoDelResultado({ ...r, anulados: 0, rangos: [] })).toBe('La caja 7F3A2B no tenía folios sin usar: no se anuló nada.')
  })

  it('ningún texto lleva guion largo', () => {
    const todos = [
      ...Object.values(filaDeLaCaja(caja())),
      ...loQuePasaAlAnular(caja()),
      textoDelResultado({ dispositivoId: ID, anulados: 2, rangos: [{ tipoDte: 39, desde: 1, hasta: 2 }], dia: '2026-10-30', motivo: '' }),
    ]
    expect(todos.filter((t) => t !== null && /[—–]/.test(t))).toEqual([])
  })
})
