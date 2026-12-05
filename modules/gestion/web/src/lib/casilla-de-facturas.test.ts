import { describe, expect, it } from 'vitest'
import type { FacturaLeida } from '../api/proveedores'
import { avisoDeVersiones, cuandoLlego, laDelDocumento, marcaDelTimbre, nombreDelDocumento } from './casilla-de-facturas'

describe('la casilla de facturas en la pantalla', () => {
  it('lo que no tiene el timbre verificado se marca en rojo: puede ser una factura falsa', () => {
    expect(marcaDelTimbre({ timbre: 'verificado' }).tono).toBe('green')
    expect(marcaDelTimbre({ timbre: 'de_prueba' }).tono).toBe('amber')
    expect(marcaDelTimbre({ timbre: 'invalido' })).toEqual({ texto: 'timbre no válido, puede ser falsa', tono: 'red' })
    expect(marcaDelTimbre({ timbre: 'sin_timbre' }).tono).toBe('red')
  })

  it('dos versiones del mismo folio se avisan; una sola, no', () => {
    expect(avisoDeVersiones({ versiones: 2 })).toMatch(/2 versiones distintas/)
    expect(avisoDeVersiones({ versiones: 1 })).toBeNull()
  })

  it('nombra el documento como lo dice el comerciante', () => {
    expect(nombreDelDocumento({ tipoDte: 61, folio: 311 })).toBe('Nota de crédito N° 311')
    expect(nombreDelDocumento({ tipoDte: 99, folio: 1 })).toBe('Documento 99 N° 1')
  })

  it('de un envío con varias facturas, revisar una muestra solo esa', () => {
    const f = (tipoDte: number, folio: number) => ({ tipoDte, folio }) as FacturaLeida
    expect(laDelDocumento([f(33, 4521), f(61, 311), f(33, 4522)], { tipoDte: 33, folio: 4522 })).toEqual([
      f(33, 4522),
    ])
  })

  it('dice cuándo llegó en palabras', () => {
    const ahora = new Date(2026, 9, 11, 18)
    expect(cuandoLlego(new Date(2026, 9, 11, 9).toISOString(), ahora)).toBe('llegó hoy')
    expect(cuandoLlego(new Date(2026, 9, 10, 23).toISOString(), ahora)).toBe('llegó ayer')
    expect(cuandoLlego(new Date(2026, 9, 7, 9).toISOString(), ahora)).toBe('llegó hace 4 días')
  })
})
