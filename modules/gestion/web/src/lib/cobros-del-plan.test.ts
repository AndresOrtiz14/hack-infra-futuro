import { describe, expect, it } from 'vitest'
import type { PagoDelPlan } from '../api/plan'
import {
  COBROS_QUE_SE_MUESTRAN,
  cobrosQueNoSeMuestran,
  comoSePago,
  lineaDeCobro,
  lineasDeCobros,
  parteDeCobrosVisible,
} from './cobros-del-plan'

function unCobro(cambios: Partial<PagoDelPlan> = {}): PagoDelPlan {
  return {
    fecha: '2026-09-12T14:05:00.000Z',
    monto: 59990,
    plan: 'inicio',
    medio: 'flow',
    periodoDesde: '2026-09-12T14:05:00.000Z',
    periodoHasta: '2026-10-12T14:05:00.000Z',
    ...cambios,
  }
}

describe('los cobros del plan, como los lee el dueño', () => {
  it('cada cobro dice cuándo, qué plan, cuánto y con qué se pagó', () => {
    expect(lineaDeCobro(unCobro())).toEqual({
      fecha: '12-09-2026',
      plan: 'Plan HiGestio',
      monto: '$59.990',
      medio: 'Con tu tarjeta',
    })
  })

  it('un cargo de adicionales dice Adicionales, no el nombre del plan', () => {
    expect(lineaDeCobro(unCobro({ concepto: 'Adicionales', monto: 1234 }))).toEqual({
      fecha: '12-09-2026',
      plan: 'Adicionales',
      monto: '$1.234',
      medio: 'Con tu tarjeta',
    })
  })

  it('con concepto Plan, o sin el campo (backend de antes), dice el plan', () => {
    expect(lineaDeCobro(unCobro({ concepto: 'Plan' })).plan).toBe('Plan HiGestio')
    expect(lineaDeCobro(unCobro({ concepto: undefined })).plan).toBe('Plan HiGestio')
  })

  it('la pasarela simulada también es "tu tarjeta": que sea de prueba es cosa nuestra', () => {
    expect(comoSePago('simulada')).toBe('Con tu tarjeta')
    expect(comoSePago('transferencia')).toBe('Transferencia')
    expect(comoSePago('efectivo')).toBe('Efectivo')
    expect(comoSePago('un medio que todavía no existe')).toBe('Otro medio')
  })

  it('el plan que ya no se vende se lee con su nombre, no con su código', () => {
    expect(lineaDeCobro(unCobro({ plan: 'pro', monto: 89990 })).plan).toBe('Plan Pro')
  })

  it('muestra hasta doce cobros y dice cuántos quedaron fuera', () => {
    const muchos = Array.from({ length: 15 }, (_, i) => unCobro({ monto: 1000 + i }))
    expect(lineasDeCobros(muchos)).toHaveLength(COBROS_QUE_SE_MUESTRAN)
    expect(cobrosQueNoSeMuestran(muchos)).toBe(3)
    expect(cobrosQueNoSeMuestran([unCobro()])).toBe(0)
  })

  it('conserva el orden en que llegan: el backend los manda del más nuevo al más viejo', () => {
    const lineas = lineasDeCobros([
      unCobro({ fecha: '2026-09-12T14:05:00.000Z' }),
      unCobro({ fecha: '2026-08-12T14:05:00.000Z' }),
    ])
    expect(lineas.map((l) => l.fecha)).toEqual(['12-09-2026', '12-08-2026'])
  })

  it('SIN COBROS NO SE MUESTRA NADA: al que está probando no se le arma una lista vacía', () => {
    expect(parteDeCobrosVisible([], true)).toBe(false)
    expect(parteDeCobrosVisible(null, true)).toBe(false)
    expect(lineasDeCobros(null)).toEqual([])
  })

  it('los cobros son del dueño: al cajero no se le muestran', () => {
    expect(parteDeCobrosVisible([unCobro()], false)).toBe(false)
    expect(parteDeCobrosVisible([unCobro()], true)).toBe(true)
  })
})
