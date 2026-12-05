import { describe, expect, it } from 'vitest'
import { REFRESCO_CADA_MS, REFRESCO_MINIMO_MS, tocaRefrescar } from './refrescar-lo-visible'

const base = { motivo: 'reloj' as const, visible: true, enLinea: true, ultimoMs: 0 }

describe('tocaRefrescar', () => {
  it('con la pantalla a la vista, el reloj pregunta', () => {
    expect(tocaRefrescar({ ...base, ahoraMs: REFRESCO_CADA_MS })).toBe(true)
  })

  it('al volver a la pestaña pregunta si pasó el mínimo', () => {
    expect(tocaRefrescar({ ...base, motivo: 'volvio', ahoraMs: REFRESCO_MINIMO_MS })).toBe(true)
  })

  it('cambiar de pestaña y volver enseguida no es otra consulta', () => {
    expect(tocaRefrescar({ ...base, motivo: 'volvio', ahoraMs: REFRESCO_MINIMO_MS - 1 })).toBe(false)
  })

  it('con la pestaña escondida no pregunta', () => {
    expect(tocaRefrescar({ ...base, visible: false, ahoraMs: REFRESCO_CADA_MS * 10 })).toBe(false)
  })

  it('sin conexión no pregunta; al volver la red, sí', () => {
    expect(tocaRefrescar({ ...base, enLinea: false, ahoraMs: REFRESCO_CADA_MS })).toBe(false)
    expect(tocaRefrescar({ ...base, motivo: 'conexion', ahoraMs: REFRESCO_CADA_MS })).toBe(true)
  })

  it('el piso es de todos los motivos: dos seguidos no hacen dos consultas', () => {
    expect(tocaRefrescar({ ...base, motivo: 'conexion', ultimoMs: 1000, ahoraMs: 2000 })).toBe(false)
  })
})
