import { describe, expect, it } from 'vitest'
import { lecturaDeLaFicha } from './ficha-de-stock'

describe('Una ficha de stock en pantalla', () => {
  it('con faltante se lee 0 en góndola y cuánto falta, en rojo', () => {
    expect(lecturaDeLaFicha({ cantidad: -5, bajoMinimo: true }, 1000)).toEqual({
      enGondola: 0,
      faltan: 5,
      tono: 'font-medium text-error',
      plata: null,
    })
  })

  it('bajo el mínimo va en ámbar y con su plata al costo', () => {
    expect(lecturaDeLaFicha({ cantidad: 3, bajoMinimo: true }, 1600)).toEqual({
      enGondola: 3,
      faltan: null,
      tono: 'font-medium text-alerta',
      plata: 4800,
    })
  })

  it('sin costo cargado no inventa la plata', () => {
    expect(lecturaDeLaFicha({ cantidad: 10, bajoMinimo: false }, null)).toMatchObject({ tono: '', plata: null })
  })
})
