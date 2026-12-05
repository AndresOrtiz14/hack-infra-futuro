import { describe, expect, it } from 'vitest'
import type { TarjetaPorDia } from '../api/caja'
import { depositoDelDia, diaConSemana, estadoEnPalabras, lleganSinUbicar, resumenDeLaTarjeta } from './tarjeta-dia-por-dia'

const base: TarjetaPorDia = {
  desde: '2026-09-14',
  hasta: '2026-10-19',
  diasHabilesDeEspera: 2,
  dias: [],
  atrasados: 0,
  porLlegar: 0,
  pendienteDeAbono: 0,
}

describe('la tarjeta día por día', () => {
  it('dice cada estado en palabras del mostrador', () => {
    expect(estadoEnPalabras({ vendido: 1, estado: 'llego', deposito: { id: 'd', fecha: '2026-10-14' } })).toEqual({ texto: 'llegó el 14-10', tono: 'green' })
    expect(estadoEnPalabras({ vendido: 1, estado: 'esperando', deposito: null }).texto).toBe('por llegar')
    expect(estadoEnPalabras({ vendido: 1, estado: 'atrasado', deposito: null }).tono).toBe('red')
  })

  it('el día lleva su día de la semana', () => {
    expect(diaConSemana('2026-10-12')).toBe('lun 12-10')
    expect(diaConSemana('2026-10-18')).toBe('dom 18-10')
  })

  it('tocar un día propone ese día y ese medio, y nada si ya llegó', () => {
    const dia = {
      dia: '2026-10-12',
      debito: { vendido: 60000, estado: 'llego' as const, deposito: { id: 'd', fecha: '2026-10-13' } },
      credito: { vendido: 40000, estado: 'atrasado' as const, deposito: null },
      diasHabiles: 4,
    }
    expect(depositoDelDia(dia, 'credito')).toEqual({ desde: '2026-10-12', hasta: '2026-10-12', medio: 'credito', vendido: 40000 })
    expect(depositoDelDia(dia, 'debito')).toBeNull()
  })

  it('arriba, lo atrasado primero', () => {
    const atrasado = { vendido: 1, estado: 'atrasado' as const, deposito: null }
    // Un día con débito y crédito atrasados es UN día, no dos.
    expect(
      resumenDeLaTarjeta({
        ...base,
        dias: [
          { dia: '2026-10-13', debito: atrasado, credito: atrasado, diasHabiles: 4 },
          { dia: '2026-10-12', debito: atrasado, credito: null, diasHabiles: 5 },
        ],
        atrasados: 3,
        porLlegar: 50000,
      }),
    ).toBe('2 días de ventas con tarjeta no han llegado al banco después de 2 días hábiles. Por llegar: $50.000.')
    expect(resumenDeLaTarjeta(base)).toBe('No hay ventas con tarjeta en las últimas semanas.')
  })

  it('con "por cobrar" en cero, lo que no se ubicó llegó en un depósito anotado sin días', () => {
    expect(lleganSinUbicar({ ...base, porLlegar: 1000, pendienteDeAbono: 0 })).toBe(true)
    expect(lleganSinUbicar({ ...base, porLlegar: 1000, pendienteDeAbono: 1000 })).toBe(false)
  })
})

/**
 * Un día se marcaba "llegó" con cualquier depósito que lo cubriera, aunque
 * trajera menos de lo vendido. Ahora el servidor dice "incompleto".
 */
describe('el día que llegó incompleto', () => {
  const incompleto = { vendido: 50000, estado: 'incompleto' as const, deposito: { id: 'd', fecha: '2026-10-14', faltante: 20000 } }

  it('dice cuánto falta, en ámbar y no en verde', () => {
    expect(estadoEnPalabras(incompleto)).toEqual({ texto: 'llegó incompleto: faltan $20.000', tono: 'amber' })
  })

  it('no ofrece "Ya llegó": otro depósito en esos días se pisaría', () => {
    expect(depositoDelDia({ dia: '2026-10-13', debito: incompleto, credito: null, diasHabiles: 1 }, 'debito')).toBeNull()
  })

  it('el resumen lo cuenta', () => {
    const t = {
      desde: '2026-10-01',
      hasta: '2026-10-20',
      diasHabilesDeEspera: 2,
      dias: [{ dia: '2026-10-13', debito: incompleto, credito: null, diasHabiles: 5 }],
      atrasados: 0,
      porLlegar: 20000,
      pendienteDeAbono: 20000,
    }
    expect(resumenDeLaTarjeta(t)).toBe('Un día de ventas con tarjeta llegó incompleto: el depósito trajo menos de lo vendido. Por llegar: $20.000.')
  })
})
