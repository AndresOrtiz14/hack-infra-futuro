import { describe, expect, it } from 'vitest'
import type { Notificacion } from '../api/notificaciones'
import { AVISOS_POR_VEZ, MAXIMO_DE_AVISOS, comoPagina, losQueNoSeVen, siguienteTope } from './campana-con-tope'

const avisos = (cuantos: number): Notificacion[] =>
  Array.from({ length: cuantos }, (_, i) => ({
    id: `a${i}`,
    tipo: 'stock_bajo',
    titulo: `Aviso ${i}`,
    mensaje: '',
    esParaTodoElTenant: true,
    occurredOn: '2026-11-29T12:00:00Z',
  }))

describe('la campana con tope (#146)', () => {
  it('con 120 sin leer muestra 50, dice cuántos faltan y ofrece 50 más', () => {
    const pagina = { avisos: avisos(50), total: 120 }
    expect(losQueNoSeVen(pagina)).toBe('Hay 70 avisos más, más antiguos.')
    expect(siguienteTope(AVISOS_POR_VEZ, pagina)).toBe(100)
  })

  it('si se ven todos no ofrece más ni dice nada', () => {
    const pagina = { avisos: avisos(12), total: 12 }
    expect(losQueNoSeVen(pagina)).toBeNull()
    expect(siguienteTope(AVISOS_POR_VEZ, pagina)).toBeNull()
  })

  it('no pide más de 200 de una vez', () => {
    expect(siguienteTope(150, { avisos: avisos(150), total: 400 })).toBe(MAXIMO_DE_AVISOS)
    expect(siguienteTope(MAXIMO_DE_AVISOS, { avisos: avisos(200), total: 400 })).toBeNull()
  })

  it('con el servidor de antes la lista sola es todo lo que hay', () => {
    expect(comoPagina(avisos(3))).toEqual({ avisos: avisos(3), total: 3 })
    expect(comoPagina({ avisos: avisos(1), total: 9 }).total).toBe(9)
  })

  it('uno solo se dice en singular', () => {
    expect(losQueNoSeVen({ avisos: avisos(50), total: 51 })).toBe('Hay 1 aviso más, más antiguo.')
  })
})
