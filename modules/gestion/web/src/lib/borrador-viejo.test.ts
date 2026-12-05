import { describe, expect, it } from 'vitest'
import { preguntaAntesDeEmitir } from './borrador-viejo'

const HOY = new Date(2026, 9, 18, 12, 0) // 18-10-2026 al mediodía, hora local

function borrador(fecha: Date, tipoDocumento = 'boleta', total = 8200) {
  return { fecha: fecha.toISOString(), tipoDocumento, totales: { total } }
}

describe('preguntar antes de emitir un borrador de otro día', () => {
  it('el borrador de hace unas horas se emite sin preguntar', () => {
    expect(preguntaAntesDeEmitir(borrador(new Date(2026, 9, 17, 22, 0)), HOY)).toBeNull()
  })

  it('el de hace más de un día dice su fecha, su monto y que sale con fecha de hoy', () => {
    const p = preguntaAntesDeEmitir(borrador(new Date(2026, 8, 2, 16, 28)), HOY)
    expect(p).not.toBeNull()
    expect(p?.texto).toContain('Este borrador es del 02-09')
    expect(p?.texto).toContain('$8.200')
    expect(p?.texto).toContain('la boleta sale con fecha de hoy, 18-10')
    expect(p?.boton).toBe('Sí, emitir con fecha de hoy')
  })

  it('a la factura le agrega que el cliente la recibe con esa fecha', () => {
    const p = preguntaAntesDeEmitir(borrador(new Date(2026, 7, 20), 'factura'), HOY)
    expect(p?.texto).toContain('la factura sale con fecha de hoy')
    expect(p?.texto).toContain('Tu cliente la recibe con esa fecha')
  })

  it('el comprobante interno va con su artículo', () => {
    const p = preguntaAntesDeEmitir(borrador(new Date(2026, 7, 20), 'ticket'), HOY)
    expect(p?.texto).toContain('el comprobante interno sale')
  })

  it('de otro año, la fecha lleva el año', () => {
    const p = preguntaAntesDeEmitir(borrador(new Date(2025, 11, 30)), HOY)
    expect(p?.texto).toContain('30-12-2025')
  })

  it('una fecha que no se puede leer no frena la emisión', () => {
    expect(preguntaAntesDeEmitir({ fecha: 'x', tipoDocumento: 'boleta', totales: { total: 1 } }, HOY)).toBeNull()
  })
})
